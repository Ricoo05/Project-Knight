// Everything around the hands: face, arms, objects and light. It runs on the processor instead of the graphics
// card, takes one job at a time and rests in between, so it can never cost the picture a frame.

import { FaceLandmarker, ObjectDetector, PoseLandmarker } from '@mediapipe/tasks-vision';
import { now } from '../core/time.ts';
import { loadEngine } from './mediapipe.ts';
import type { ContextCommand, ContextResult, WorkerNotice } from './messages.ts';
import { sealNetwork } from './offline.ts';

sealNetwork();

type Job = 'face' | 'body' | 'objects' | 'light';

/** Wished time between two runs of a job, in milliseconds. */
const EVERY: Record<Job, number> = { face: 55, body: 85, objects: 900, light: 400 };
/** Share of one processor core this worker may use. */
const DUTY = 0.6;

const wanted: Record<Job, boolean> = { face: true, body: true, objects: true, light: true };
const last: Record<Job, number> = { face: 0, body: 0, objects: 0, light: 0 };
let face: FaceLandmarker | null = null;
let body: PoseLandmarker | null = null;
let objects: ObjectDetector | null = null;
let frames: MessagePort | null = null;
let stamp = 0;

const small = new OffscreenCanvas(64, 36);
const pen = small.getContext('2d', { willReadFrequently: true, alpha: false })!;

const post = (message: ContextResult | WorkerNotice, transfer: Transferable[] = []) =>
  self.postMessage(message, { transfer });
const DEG = 180 / Math.PI;

function seeFace(frame: VideoFrame, time: number) {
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

function seeBody(frame: VideoFrame, time: number) {
  const start = now();
  const r = body!.detectForVideo(frame, ++stamp);
  const marks = r.landmarks[0];
  if (!marks) return post({ type: 'body', time, ms: now() - start, points: null });
  const points = new Float32Array(33 * 4);
  marks.forEach((p, i) => {
    points[i * 4] = 1 - p.x;
    points[i * 4 + 1] = p.y;
    points[i * 4 + 2] = p.z;
    points[i * 4 + 3] = p.visibility ?? 0;
  });
  post({ type: 'body', time, ms: now() - start, points }, [points.buffer]);
}

function seeObjects(frame: VideoFrame, time: number) {
  const start = now();
  const { displayWidth: w, displayHeight: h } = frame;
  const r = objects!.detectForVideo(frame, ++stamp);
  const items = r.detections.flatMap((d) => {
    const c = d.categories[0];
    const b = d.boundingBox;
    // The person in front of the camera is no news.
    if (!c || !b || c.categoryName === 'person') return [];
    return [
      {
        name: c.categoryName,
        score: c.score,
        x: 1 - (b.originX + b.width) / w,
        y: b.originY / h,
        w: b.width / w,
        h: b.height / h,
      },
    ];
  });
  post({ type: 'objects', time, ms: now() - start, items });
}

/** Where the light comes from, and whether the picture is good enough to track in. */
function seeLight(frame: VideoFrame, time: number) {
  const w = small.width;
  const h = small.height;
  pen.drawImage(frame, 0, 0, w, h);
  const { data } = pen.getImageData(0, 0, w, h);
  const sums = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  let light = 0;
  let edges = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const c = [0, 1, 2].map((k) => (data[i + k]! / 255) ** 2.2);
      const grey = data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11;
      light += grey;
      if (x > 0) edges += Math.abs(grey - (data[i - 4]! * 0.3 + data[i - 3]! * 0.59 + data[i - 2]! * 0.11));
      // The image arrives unmirrored, so its right half is the left of the picture on screen.
      for (const s of [x > w / 2 ? 0 : 1, y < h / 2 ? 2 : 3]) {
        for (let k = 0; k < 3; k++) sums[s]![k]! += c[k]!;
        sums[s]![3]!++;
      }
    }
  }
  const n = w * h;
  post({
    type: 'light',
    time,
    brightness: light / n / 255,
    sharpness: Math.min(1, edges / n / 14),
    sides: sums.map((s) => [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!] as [number, number, number]),
  });
}

const RUN: Record<Job, (frame: VideoFrame, time: number) => void> = {
  face: seeFace,
  body: seeBody,
  objects: seeObjects,
  light: seeLight,
};
const loaded: Record<Job, () => boolean> = {
  face: () => !!face,
  body: () => !!body,
  objects: () => !!objects,
  light: () => true,
};

function work({ data }: MessageEvent<{ frame: VideoFrame; time: number }>) {
  const { frame, time } = data;
  const start = now();
  // The job that is most overdue relative to its rhythm goes first.
  const due = (Object.keys(EVERY) as Job[])
    .filter((j) => wanted[j] && loaded[j]() && start - last[j] >= EVERY[j])
    .sort((a, b) => (start - last[b]) / EVERY[b] - (start - last[a]) / EVERY[a])[0];
  try {
    if (due) {
      last[due] = start;
      RUN[due](frame, time);
    }
  } catch (e) {
    if (due) wanted[due] = false;
    post({ type: 'failed', reason: `${due}: ${e instanceof Error ? e.message : e}` });
  } finally {
    frame.close();
  }
  const spent = now() - start;
  setTimeout(() => frames?.postMessage('next'), Math.min(200, spent / DUTY - spent));
}

async function load(base: string) {
  const files = await loadEngine(base);
  const options = (file: string) => ({
    baseOptions: { modelAssetPath: `${base}static/models/${file}`, delegate: 'CPU' as const },
    canvas: new OffscreenCanvas(1, 1),
    runningMode: 'VIDEO' as const,
  });
  frames?.postMessage('next');
  face = await FaceLandmarker.createFromOptions(files, {
    ...options('face_landmarker.task'),
    numFaces: 1,
    outputFacialTransformationMatrixes: true,
  });
  body = await PoseLandmarker.createFromOptions(files, {
    ...options('pose_landmarker_lite.task'),
    minPoseDetectionConfidence: 0.55,
  });
  objects = await ObjectDetector.createFromOptions(files, {
    ...options('efficientdet_lite0.tflite'),
    maxResults: 6,
    scoreThreshold: 0.45,
  });
  post({ type: 'ready', detail: 'CPU' });
}

self.onmessage = ({ data }: MessageEvent<ContextCommand>) => {
  if (data.type === 'enable') {
    wanted.face = data.face;
    wanted.body = data.body;
    wanted.objects = data.objects;
    return;
  }
  frames = data.frames;
  frames.onmessage = work;
  load(data.base).catch((e) => post({ type: 'failed', reason: String(e?.message ?? e) }));
};
