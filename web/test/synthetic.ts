// Hands with a known answer: pose the kinematic model, then observe it the way a camera and the network would.
import { ANGLES, defaultShape, HandKinematics, type HandShape, LIMITS } from '../src/core/hand-model.ts';
import type { HandObservation } from '../src/core/hand-solver.ts';
import { matFromQ, qExp } from '../src/core/math.ts';
import type { Detection, Side } from '../src/core/tracker.ts';

export function random(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const range = (a: number, b: number) => a + (b - a) * next();
  const gauss = () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next());
  return { next, range, gauss };
}
export type Random = ReturnType<typeof random>;

export interface TruePose {
  position: number[];
  turn: number[];
  angles: number[];
  chirality: 1 | -1;
}

export function randomPose(r: Random): TruePose {
  const z = -r.range(0.3, 0.8);
  return {
    position: [z * -r.range(-0.4, 0.4), z * -r.range(-0.35, 0.1), z],
    // Any palm direction within 60 degrees of facing the camera or facing away from it.
    turn: [r.range(-0.7, 0.7), r.range(-0.7, 0.7) + (r.next() < 0.5 ? Math.PI : 0), r.range(-0.6, 0.6)],
    angles: Array.from({ length: ANGLES }, (_, k) => {
      const [lo, hi] = LIMITS[k]!;
      return k === 2 ? 0 : lo + (hi - lo) * r.range(0.25, 0.75);
    }),
    chirality: r.next() < 0.5 ? 1 : -1,
  };
}

export function joints(pose: TruePose, shape: HandShape = defaultShape()) {
  const kin = new HandKinematics();
  const rot = new Float64Array(9);
  matFromQ(rot, qExp(new Float64Array(4), pose.turn[0]!, pose.turn[1]!, pose.turn[2]!));
  kin.update(shape, pose.chirality, pose.position, rot, pose.angles);
  return kin;
}

/** `pixel` is image noise on the plane at distance 1, `depth` the noise of the metric landmarks in metres. */
export function observe(pose: TruePose, r: Random, pixel = 0, depth = 0, shape?: HandShape): HandObservation {
  const { joints: j } = joints(pose, shape);
  const rays = new Float64Array(42);
  const world = new Float64Array(63);
  let u = 0;
  let v = 0;
  for (let i = 0; i < 21; i++) {
    rays[i * 2] = j[i * 3]! / -j[i * 3 + 2]! + pixel * r.gauss();
    rays[i * 2 + 1] = j[i * 3 + 1]! / -j[i * 3 + 2]! + pixel * r.gauss();
    if ([0, 5, 9, 13, 17].includes(i)) {
      u += rays[i * 2]! / 5;
      v += rays[i * 2 + 1]! / 5;
    }
  }
  // The network reports the hand as if the ray through the palm were straight ahead.
  const off = Math.hypot(u, v) || 1;
  const a = Math.atan(off);
  const m = matFromQ(new Float64Array(9), qExp(new Float64Array(4), (-v / off) * a, (u / off) * a, 0));
  for (let i = 0; i < 21; i++) {
    const p = [0, 1, 2].map((k) => j[i * 3 + k]! - pose.position[k]!);
    for (let k = 0; k < 3; k++)
      world[i * 3 + k] =
        m[k * 3]! * p[0]! +
        m[k * 3 + 1]! * p[1]! +
        m[k * 3 + 2]! * p[2]! +
        depth * (k === 2 ? 1 : 0.4) * r.gauss();
  }
  return { rays, world, chirality: pose.chirality };
}

/** The named hand poses that people use, as joint angles in degrees. */
export const POSES = (() => {
  const thumbIn = [0, 38, 0, 45, 40];
  const thumbOut = [-12, 2, 0, 8, 6];
  const straight = [0, 4, 8, 5];
  const folded = [0, 82, 100, 55];
  const make = (thumb: number[], ...fingers: number[][]) =>
    [...thumb, ...fingers.flat()].map((d) => (d * Math.PI) / 180);
  return {
    open: make(thumbOut, [6, 2, 5, 3], straight, [-4, 4, 8, 5], [-9, 4, 8, 5]),
    point: make(thumbIn, straight, folded, folded, folded),
    v: make(thumbIn, [11, 4, 6, 4], [-9, 4, 6, 4], folded, folded),
    three: make(thumbIn, [9, 4, 6, 4], straight, [-7, 4, 6, 4], folded),
    pinch: make([-13, 37, 0, 0, 42], [0, 52, 52, 23], folded, folded, folded),
    fist: make(thumbIn, [0, 88, 108, 70], [0, 88, 108, 70], [0, 88, 108, 70], [0, 88, 108, 70]),
  };
})();

/** A detection of a hand facing the camera, for the tracker and the gesture rules. */
export function detect(
  side: Side,
  angles: number[],
  x: number,
  y: number,
  z = 0.5,
  aspect = 16 / 9,
  tan = 0.7,
): Detection {
  const pose: TruePose = {
    position: [x * z, y * z, -z],
    turn: [0, Math.PI, 0],
    angles,
    chirality: side === 'right' ? -1 : 1,
  };
  const o = observe(pose, random(1));
  const image = new Float32Array(63);
  for (let i = 0; i < 21; i++) {
    image[i * 3] = 0.5 + o.rays[i * 2]! / tan / 2;
    image[i * 3 + 1] = 0.5 - (o.rays[i * 2 + 1]! * aspect) / tan / 2;
  }
  return { side, score: 0.98, image, world: Float32Array.from(o.world), sign: 'None', signScore: 0 };
}
