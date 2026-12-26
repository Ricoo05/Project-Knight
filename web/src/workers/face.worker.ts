// The face has a worker of its own, so that the lens on the visor can stay on the eye while it moves. It runs on
// the processor: the graphics card has enough to do.

import { FaceLandmarker } from '@mediapipe/tasks-vision';
import { now } from '../core/time.ts';
import { loadEngine } from './mediapipe.ts';
import type { FaceCommand, FaceSeen, WorkerNotice } from './messages.ts';
import { sealNetwork } from './offline.ts';

sealNetwork();

/** Share of one processor core this worker may use. */
const DUTY = 0.88;
const DEG = 180 / Math.PI;

let face: FaceLandmarker | null = null;
let frames: MessagePort | null = null;
/** Wished time between two looks, in milliseconds. */
let every = 0;
let stamp = 0;

const post = (message: FaceSeen | WorkerNotice, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });

function look(frame: VideoFrame, time: number) {
  const start = now();
  const r = face!.detectForVideo(frame, ++stamp);
  const marks = r.faceLandmarks[0];
  const m = r.facialTransformationMatrixes[0]?.data;
  if (!marks || !m) return post({ type: 'face', time, ms: now() - start, points: null, head: null });
  const points = new Float32Array(marks.length * 3);
  marks.forEach((p, i) => {
    points[i * 3] = 1 - p.x;
    points[i * 3 + 1] = p.y;
    points[i * 3 + 2] = p.z;
  });
  // Column-major matrix in centimetres. Mirroring flips x, and with it the yaw and roll.
  const yaw = Math.atan2(m[8]!, m[10]!) * DEG;
  const pitch = Math.asin(Math.max(-1, Math.min(1, -m[9]!))) * DEG;
  const roll = Math.atan2(m[1]!, m[5]!) * DEG;
  const head = { x: -m[12]! / 100, y: m[13]! / 100, z: m[14]! / 100, yaw: -yaw, pitch, roll: -roll };
  post({ type: 'face', time, ms: now() - start, points, head }, [points.buffer]);
}

function work({ data }: MessageEvent<{ frame: VideoFrame; time: number }>) {
  const { frame, time } = data;
  const start = now();
  try {
    if (face) look(frame, time);
  } catch (e) {
    face = null;
    post({ type: 'failed', reason: `face: ${e instanceof Error ? e.message : e}` });
  } finally {
    frame.close();
  }
  const spent = now() - start;
  const rest = Math.max(every - spent, Math.min(200, spent / DUTY - spent));
  if (rest > 1) setTimeout(() => frames?.postMessage('next'), rest);
  else frames?.postMessage('next');
}

async function load(base: string) {
  face = await FaceLandmarker.createFromOptions(await loadEngine(base), {
    baseOptions: { modelAssetPath: `${base}static/models/face_landmarker.task`, delegate: 'CPU' },
    canvas: new OffscreenCanvas(1, 1),
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  });
  frames?.postMessage('next');
}

self.onmessage = ({ data }: MessageEvent<FaceCommand>) => {
  if (data.type === 'pace') {
    every = data.every;
    return;
  }
  frames = data.frames;
  frames.onmessage = work;
  load(data.base).catch((e) => post({ type: 'failed', reason: String(e?.message ?? e) }));
};
