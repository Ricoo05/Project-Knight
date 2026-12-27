// Finds hands in every camera frame, keeps track of who is who, and fits the hand model.

import { GestureRecognizer } from '@mediapipe/tasks-vision';
import { FrameClock } from '../core/clock.ts';
import { features, nameSign } from '../core/gestures.ts';
import { type HandPose, HandSolver } from '../core/hand-solver.ts';
import { now } from '../core/time.ts';
import { type Detection, HandTracker } from '../core/tracker.ts';
import { Exposure } from './exposure.ts';
import { loadEngine } from './mediapipe.ts';
import type { HandsCommand, HandsFrame, SeenHand, WorkerNotice } from './messages.ts';
import { sealNetwork } from './offline.ts';

sealNetwork();

let recognizer: GestureRecognizer | null = null;
let readers: { port: MessagePort; waiting: boolean }[] = [];
let busy = false;
let lastStamp = 0;
const clock = new FrameClock();
const tracker = new HandTracker();
const exposure = new Exposure();
const solvers = new Map<number, { solver: HandSolver; pose: HandPose | null; time: number }>();
/** Recent differences between arrival and the camera's own timestamps. The smallest is the true offset. */
const delays: number[] = [];

const post = (message: HandsFrame | WorkerNotice, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

async function load(base: string) {
  const files = await loadEngine(base);
  const create = (delegate: 'GPU' | 'CPU') =>
    GestureRecognizer.createFromOptions(files, {
      baseOptions: { modelAssetPath: `${base}static/models/gesture_recognizer.task`, delegate },
      canvas: new OffscreenCanvas(1, 1),
      runningMode: 'VIDEO',
      numHands: 2,
      // Low, because a hand in motion or in the dark is hard to see. The tracker throws out what is not a hand.
      minHandDetectionConfidence: 0.4,
      minHandPresenceConfidence: 0.3,
      minTrackingConfidence: 0.1,
    });
  let device = 'GPU';
  let made: GestureRecognizer;
  try {
    made = await create('GPU');
  } catch {
    device = 'CPU';
    made = await create('CPU');
  }
  // The first runs compile shaders. Do that now instead of on the first real frame.
  const blank = new OffscreenCanvas(1280, 720);
  blank.getContext('2d')!.fillRect(0, 0, 1280, 720);
  for (let i = 0; i < 4; i++) made.recognizeForVideo(blank.transferToImageBitmap(), ++lastStamp);
  exposure.warm(blank);
  recognizer = made;
  post({ type: 'ready', detail: device });
}

function captureTime(stamp: number, arrived: number) {
  delays.push(arrived - stamp);
  if (delays.length > 90) delays.shift();
  const beat = clock.tick(stamp);
  return { ...beat, time: beat.time + Math.min(...delays) };
}

function process(frame: VideoFrame | ImageBitmap, stamp: number, tan: number) {
  const arrived = now();
  if (!recognizer) {
    frame.close();
    return;
  }
  const width = 'displayWidth' in frame ? frame.displayWidth : frame.width;
  const height = 'displayHeight' in frame ? frame.displayHeight : frame.height;
  const aspect = width / height;
  const beat = captureTime(stamp, arrived);
  for (const reader of readers) {
    if (!reader.waiting || !('clone' in frame)) continue;
    reader.waiting = false;
    const copy = frame.clone();
    reader.port.postMessage({ frame: copy, time: beat.time }, [copy]);
  }

  const start = now();
  lastStamp = Math.max(lastStamp + 1, Math.round(stamp));
  const found = recognizer.recognizeForVideo(exposure.lighten(frame, width, height), lastStamp);
  const recognised = now();

  const detections = found.landmarks.map((points, i): Detection => {
    const image = new Float32Array(63);
    const world = new Float32Array(63);
    points.forEach((p, k) => {
      // Everything from here on is mirrored, like the picture on screen.
      image[k * 3] = 1 - p.x;
      image[k * 3 + 1] = p.y;
      image[k * 3 + 2] = p.z;
      const w = found.worldLandmarks[i]![k]!;
      world[k * 3] = -w.x;
      world[k * 3 + 1] = -w.y;
      world[k * 3 + 2] = -w.z;
    });
    const label = found.handedness[i]![0]!;
    const sign = found.gestures[i]?.[0];
    return {
      side: label.categoryName === 'Right' ? 'right' : 'left',
      score: label.score,
      image,
      world,
      sign: sign?.categoryName ?? 'None',
      signScore: sign?.score ?? 0,
    };
  });

  const hands = tracker.update(detections, beat.time, aspect).map((track): SeenHand => {
    const { image, world, sign, signScore, score } = track.detection;
    let own = solvers.get(track.id);
    if (!own) {
      own = { solver: new HandSolver(), pose: null, time: beat.time };
      solvers.set(track.id, own);
    }
    const rays = new Float64Array(42);
    for (let k = 0; k < 21; k++) {
      rays[k * 2] = (image[k * 3]! - 0.5) * 2 * tan;
      rays[k * 2 + 1] = ((0.5 - image[k * 3 + 1]!) * 2 * tan) / aspect;
    }
    // A right hand looks like a left one in the mirror.
    const chirality = track.side === 'right' ? -1 : 1;
    own.pose = own.solver.solve({ rays, world, chirality }, track.fresh ? null : own.pose);
    own.time = beat.time;
    const f = features(world, image, aspect);
    const { base, bones } = own.solver.shape;
    return {
      id: track.id,
      side: track.side,
      fresh: track.fresh,
      score,
      image,
      pose: own.pose,
      shape: { base: base.slice(), bones: bones.slice() },
      features: f,
      sign: nameSign(f, sign, signScore),
    };
  });
  for (const [id, s] of solvers) if (beat.time - s.time > 1500) solvers.delete(id);

  post(
    {
      type: 'hands',
      frame,
      width,
      height,
      time: beat.time,
      period: beat.period,
      missed: beat.missed,
      hands,
      gain: exposure.gain,
      waited: start - arrived,
      network: recognised - start,
      solver: now() - recognised,
    },
    [frame],
  );
}

async function follow(readable: ReadableStream<VideoFrame>, tan: number) {
  clock.reset();
  delays.length = 0;
  tracker.reset();
  const reader = readable.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    process(value, value.timestamp / 1000, tan);
  }
  post({ type: 'ended' });
}

self.onmessage = ({ data }: MessageEvent<HandsCommand>) => {
  if (data.type === 'load') {
    readers = data.readers.map((port) => {
      const reader = { port, waiting: false };
      port.onmessage = () => {
        reader.waiting = true;
      };
      return reader;
    });
    load(data.base).catch((e) => post({ type: 'failed', reason: String(e?.message ?? e) }));
  } else if (data.type === 'stream') {
    follow(data.readable, data.tan).catch((e) => post({ type: 'failed', reason: String(e?.message ?? e) }));
  } else if (!busy) {
    busy = true;
    try {
      process(data.frame, data.stamp, data.tan);
    } finally {
      busy = false;
    }
  } else data.frame.close();
};
