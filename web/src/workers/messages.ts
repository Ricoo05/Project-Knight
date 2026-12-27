import type { HandFeatures, Sign } from '../core/gestures.ts';
import type { HandPose } from '../core/hand-solver.ts';
import type { Side } from '../core/tracker.ts';

export interface SeenHand {
  id: number;
  side: Side;
  /** First frame of a new identity. */
  fresh: boolean;
  /** Confidence of the network, 0..1. */
  score: number;
  /** 21 x 3, mirrored image fractions. */
  image: Float32Array;
  pose: HandPose;
  /** This person's proportions: where the fingers start, and their bone lengths. */
  shape: { base: Float64Array; bones: Float64Array };
  features: HandFeatures;
  sign: Sign;
}

export interface HandsFrame {
  type: 'hands';
  /** The camera image these hands were found in. The receiver must close it. */
  frame: VideoFrame | ImageBitmap;
  width: number;
  height: number;
  /** Capture time on the shared clock. */
  time: number;
  /** Length of a camera frame in milliseconds, and frames lost before this one. */
  period: number;
  missed: number;
  hands: SeenHand[];
  /** How much the picture was lightened for the network. 1 is not at all. */
  gain: number;
  /** Milliseconds: from arrival to the start of work, in the networks, in the solver. */
  waited: number;
  network: number;
  solver: number;
}

export interface FaceSeen {
  type: 'face';
  time: number;
  ms: number;
  /** 478 x 3, mirrored image fractions, or null without a face. */
  points: Float32Array | null;
  /** Position in metres (x right, y up, z towards the camera negative) and turn in degrees, mirrored. */
  head: { x: number; y: number; z: number; yaw: number; pitch: number; roll: number } | null;
}

export interface BodySeen {
  type: 'body';
  time: number;
  ms: number;
  /** 33 x 4: mirrored image fractions, depth in image widths, visibility. */
  points: Float32Array | null;
}

export interface ObjectsSeen {
  type: 'objects';
  time: number;
  ms: number;
  items: { name: string; score: number; x: number; y: number; w: number; h: number }[];
}

export interface LightSeen {
  type: 'light';
  time: number;
  /** Mean brightness 0..1, sharpness 0..1. */
  brightness: number;
  sharpness: number;
  /** Linear colour of the light from the left, right, top and bottom of the mirrored image. */
  sides: [number, number, number][];
}

export type ContextResult = FaceSeen | BodySeen | ObjectsSeen | LightSeen;

export type WorkerNotice =
  { type: 'ready'; detail: string } | { type: 'failed'; reason: string } | { type: 'ended' };

export type HandsCommand =
  /** Every reader asks for the next frame when it is ready for one. */
  | { type: 'load'; base: string; readers: MessagePort[] }
  /** Frames straight from the camera. `tan` is the tangent of half the horizontal field of view. */
  | { type: 'stream'; readable: ReadableStream<VideoFrame>; tan: number }
  | { type: 'frame'; frame: VideoFrame | ImageBitmap; stamp: number; tan: number };

export type ContextCommand =
  { type: 'load'; base: string; frames: MessagePort } | { type: 'enable'; body: boolean; objects: boolean };

export type FaceCommand =
  | { type: 'load'; base: string; frames: MessagePort }
  /** Shortest time between two looks at the face, in milliseconds. */
  | { type: 'pace'; every: number };
