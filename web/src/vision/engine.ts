// The page's side of vision: opens the camera, feeds the workers and keeps the latest state of everything seen.

import { Smoothed } from '../core/filter.ts';
import { doubtful, HandEstimate } from '../core/hand-estimate.ts';
import { now } from '../core/time.ts';
import type { Side } from '../core/tracker.ts';
import type {
  BodySeen,
  ContextCommand,
  ContextResult,
  FaceCommand,
  FaceSeen,
  HandsCommand,
  HandsFrame,
  LightSeen,
  ObjectsSeen,
  SeenHand,
  WorkerNotice,
} from '../workers/messages.ts';
import { type CameraFeed, guessFieldOfView, openCamera, rawFrames } from './camera.ts';
import { Meter } from './meter.ts';

export interface LiveHand {
  id: number;
  side: Side;
  seen: SeenHand;
  estimate: HandEstimate;
  /** Capture time of the last frame that showed this hand, and of the first. */
  time: number;
  since: number;
  /** Moving out of the picture: when it is not seen any more, it is gone. */
  leaving: boolean;
}

export type VisionState = 'off' | 'loading' | 'waiting' | 'live' | 'failed';

export interface VisionProblem {
  kind: 'denied' | 'missing' | 'busy' | 'engine' | 'lost';
  detail: string;
}

/** A hand that the network loses stays where it was for this long. In the dark that happens all the time. */
const LINGER = 520;
/** One that was leaving the picture, or had only just appeared, is really gone sooner. */
const LEFT = 170;
/** How far ahead, in milliseconds, a hand is followed to see whether it is leaving. */
const AHEAD = 160;
/** Without any new picture for this long, nothing is known any more. */
const SILENCE = 700;

export const STAGES = ['capture', 'hands', 'solver', 'face', 'body', 'objects', 'light', 'render'] as const;
export type StageName = (typeof STAGES)[number];

export class Vision {
  state: VisionState = 'off';
  problem: VisionProblem | null = null;
  device = '';
  feed: CameraFeed | null = null;
  /** Horizontal field of view in degrees. */
  view = 66;
  latest: HandsFrame | null = null;
  readonly hands = new Map<number, LiveHand>();
  face: FaceSeen | null = null;
  body: BodySeen | null = null;
  objects: ObjectsSeen | null = null;
  light: LightSeen | null = null;
  /** Milliseconds per run of every stage. `capture` holds the time between frames. */
  readonly meters = Object.fromEntries(STAGES.map((s) => [s, new Meter(90, 3)])) as Record<StageName, Meter>;
  missed = 0;
  frames = 0;

  /** Called for every camera frame, after the hands are up to date. */
  onFrame: (frame: HandsFrame) => void = () => undefined;
  onContext: (result: ContextResult) => void = () => undefined;
  onState: () => void = () => undefined;

  private handWorker: Worker | null = null;
  private faceWorker: Worker | null = null;
  private context: Worker | null = null;
  private ready: Promise<void> | null = null;
  private readonly forearms: Record<Side, Smoothed> = { left: forearm(), right: forearm() };
  private previous = 0;
  private stopFallback: (() => void) | null = null;

  /** Loads the networks. Safe to call early, before the camera is allowed. */
  load(): Promise<void> {
    this.ready ??= new Promise((resolve, reject) => {
      const base = new URL('.', document.baseURI).href;
      const face = new MessageChannel();
      const others = new MessageChannel();
      const hands = new Worker(new URL('../workers/hands.worker.ts', import.meta.url), {
        type: 'module',
        name: 'hands',
      });
      const faces = new Worker(new URL('../workers/face.worker.ts', import.meta.url), {
        type: 'module',
        name: 'face',
      });
      const context = new Worker(new URL('../workers/context.worker.ts', import.meta.url), {
        type: 'module',
        name: 'context',
      });
      hands.onerror = (e) => reject(new Error(e.message));
      hands.onmessage = ({ data }: MessageEvent<HandsFrame | WorkerNotice>) => {
        if (data.type === 'hands') this.receive(data);
        else if (data.type === 'ready') {
          this.device = data.detail;
          resolve();
        } else if (data.type === 'failed') {
          reject(new Error(data.reason));
          this.fail('engine', data.reason);
        } else if (this.state === 'live' && this.feed?.track.readyState === 'ended')
          this.fail('lost', 'The camera stopped.');
      };
      context.onmessage = ({ data }: MessageEvent<ContextResult | WorkerNotice>) => this.receiveContext(data);
      faces.onmessage = context.onmessage;
      const readers = [face.port1, others.port1];
      hands.postMessage({ type: 'load', base, readers } satisfies HandsCommand, readers);
      faces.postMessage({ type: 'load', base, frames: face.port2 } satisfies FaceCommand, [face.port2]);
      context.postMessage({ type: 'load', base, frames: others.port2 } satisfies ContextCommand, [
        others.port2,
      ]);
      this.handWorker = hands;
      this.faceWorker = faces;
      this.context = context;
    });
    return this.ready;
  }

  async start(deviceId?: string, view?: number) {
    this.stop();
    this.set('loading');
    try {
      const [feed] = await Promise.all([openCamera(deviceId), this.load()]);
      this.feed = feed;
      this.view = view || guessFieldOfView(feed.label);
      this.set('waiting');
      const tan = Math.tan((this.view * Math.PI) / 360);
      feed.track.onended = () => this.fail('lost', 'The camera was disconnected.');
      const readable = rawFrames(feed.track);
      if (readable) {
        this.handWorker!.postMessage({ type: 'stream', readable, tan } satisfies HandsCommand, [readable]);
      } else await this.fallback(feed.stream, tan);
    } catch (e) {
      const name = e instanceof DOMException ? e.name : '';
      const detail = e instanceof Error ? e.message : String(e);
      this.fail(
        name === 'NotAllowedError'
          ? 'denied'
          : name === 'NotFoundError' || name === 'OverconstrainedError'
            ? 'missing'
            : name === 'NotReadableError'
              ? 'busy'
              : 'engine',
        detail,
      );
    }
  }

  stop() {
    this.stopFallback?.();
    this.stopFallback = null;
    if (this.feed) {
      this.feed.track.onended = null;
      for (const t of this.feed.stream.getTracks()) t.stop();
    }
    this.feed = null;
    this.latest?.frame.close();
    this.latest = null;
    this.hands.clear();
    this.face = this.body = this.objects = null;
    this.previous = 0;
    this.set('off');
  }

  /** `face` and `body` are the shortest times between two looks at them, in milliseconds. */
  enable({ face, ...others }: { face: number; body: number; objects: boolean }) {
    this.context?.postMessage({ type: 'enable', ...others } satisfies ContextCommand);
    this.faceWorker?.postMessage({ type: 'pace', every: face } satisfies FaceCommand);
  }

  /** Direction from the wrist to the elbow, or null when the arm is not visible. */
  arm(side: Side, time: number, out: Float64Array): boolean {
    const track = this.forearms[side];
    if (!track.started || time - track.time > 700) return false;
    track.read(time, out);
    const n = Math.hypot(out[0]!, out[1]!, out[2]!);
    if (n < 1e-3) return false;
    for (let i = 0; i < 3; i++) out[i] = out[i]! / n;
    return true;
  }

  /** Forgets hands that have been gone for a while. Call once per displayed frame. */
  prune(time: number) {
    // Compared with the newest picture and not with the clock: on a slow computer every picture is old.
    const newest = this.latest?.time ?? 0;
    const silent = time - newest > SILENCE;
    for (const [id, h] of this.hands) {
      const known = !h.leaving && h.time - h.since > 200;
      if (silent || newest - h.time > (known ? LINGER : LEFT)) this.hands.delete(id);
    }
  }

  private receive(data: HandsFrame) {
    if (this.state === 'off' || this.state === 'failed') {
      data.frame.close();
      return;
    }
    this.latest?.frame.close();
    this.latest = data;
    this.frames++;
    this.missed += data.missed;
    if (this.previous) this.meters.capture.push(data.time - this.previous, data.time);
    this.previous = data.time;
    this.meters.hands.push(data.network, data.time);
    this.meters.solver.push(data.solver, data.time);
    for (const seen of data.hands) {
      let live = this.hands.get(seen.id);
      if (!live) {
        live = {
          id: seen.id,
          side: seen.side,
          seen,
          estimate: new HandEstimate(),
          time: data.time,
          since: data.time,
          leaving: false,
        };
        this.hands.set(seen.id, live);
      }
      const speed = travel(live, seen, data.time);
      live.leaving = leaving(seen, speed);
      live.seen = seen;
      live.side = seen.side;
      live.time = data.time;
      live.estimate.push(seen.pose, data.time, doubtful(seen.score, Math.hypot(...speed) * 1000));
    }
    if (this.state !== 'live') this.set('live');
    this.onFrame(data);
  }

  private receiveContext(data: ContextResult | WorkerNotice) {
    if (data.type === 'ready' || data.type === 'ended') return;
    if (data.type === 'failed') {
      console.warn('Vision context:', data.reason);
      return;
    }
    if (this.state === 'off') return;
    if (data.type === 'face') this.face = data;
    else if (data.type === 'body') {
      this.body = data;
      this.followArms(data);
    } else if (data.type === 'objects') this.objects = data;
    else this.light = data;
    if (data.type !== 'light') this.meters[data.type].push(data.ms, now());
    this.onContext(data);
  }

  private followArms({ points: p, time }: BodySeen) {
    if (!p || !this.latest) return;
    const aspect = this.latest.width / this.latest.height;
    for (const [side, elbow, wrist] of [
      ['left', 13, 15],
      ['right', 14, 16],
    ] as const) {
      if (p[elbow * 4 + 3]! < 0.35 || p[wrist * 4 + 3]! < 0.35) continue;
      const d = [0, 1, 2].map((k) => p[elbow * 4 + k]! - p[wrist * 4 + k]!);
      const v = [d[0]!, -d[1]! / aspect, -d[2]! * 0.6];
      const n = Math.hypot(...v);
      if (n > 0.02)
        this.forearms[side].push(
          v.map((e) => e / n),
          time,
        );
    }
  }

  private async fallback(stream: MediaStream, tan: number) {
    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    let live = true;
    const step = async () => {
      if (!live) return;
      const stamp = performance.now();
      const frame = await createImageBitmap(video);
      this.handWorker!.postMessage({ type: 'frame', frame, stamp, tan } satisfies HandsCommand, [frame]);
      video.requestVideoFrameCallback(step);
    };
    video.requestVideoFrameCallback(step);
    this.stopFallback = () => {
      live = false;
      video.srcObject = null;
    };
  }

  private set(state: VisionState) {
    this.problem = null;
    this.state = state;
    this.onState();
  }

  private fail(kind: VisionProblem['kind'], detail: string) {
    this.stop();
    this.problem = { kind, detail };
    this.state = 'failed';
    this.onState();
  }
}

/** Whether the middle of the palm will be at the edge of the picture in a moment. */
const leaving = ({ image }: SeenHand, speed: number[]) =>
  speed.some((v, i) => Math.abs(image[27 + i]! + v * AHEAD - 0.5) > 0.45);

/** How fast the middle of the palm crosses the picture: widths and heights per millisecond. */
function travel(live: LiveHand, { image }: SeenHand, time: number) {
  const dt = time - live.time;
  return [27, 28].map((k) => (dt > 0 ? (image[k]! - live.seen.image[k]!) / dt : 0));
}

const forearm = () => new Smoothed({ noise: [0.05, 0.05, 0.12], calm: 0.5, agile: 60 });
