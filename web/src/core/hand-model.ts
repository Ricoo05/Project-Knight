// The articulated hand. One rigid palm, a thumb with 5 joint angles and four fingers with 4 each:
// 21 angles plus 6 for where the palm is and how it is turned.
//
// Palm frame, seen on the back of a right hand with the fingers up: +x towards the little finger, +y along
// the fingers, +z out of the back of the hand. A left hand is the mirror image in x (chirality -1).

import { matMul, RAD, type Vec } from './math.ts';

export const JOINTS = 21;
export const ANGLES = 21;
export const CHAINS = 5;

/** Landmark index of the first joint of the thumb, index, middle, ring and little finger. */
export const CHAIN_START = [1, 5, 9, 13, 17] as const;
/** First angle of each chain. Thumb: spread, flex, twist, mcp, ip. Fingers: spread, mcp, pip, dip. */
export const ANGLE_START = [0, 5, 9, 13, 17] as const;
export const FINGER_NAMES = ['Thumb', 'Index', 'Middle', 'Ring', 'Little'] as const;

/** Lower and upper limit of every angle in radians, from the usual ranges of motion. */
export const LIMITS: ReadonlyArray<readonly [number, number]> = (
  [
    [-35, 40],
    [-35, 45],
    [-28, 28],
    [-12, 68],
    [-22, 88],
    ...[0, 1, 2, 3].flatMap(() => [
      [-20, 20],
      [-28, 95],
      [-6, 116],
      [-10, 82],
    ]),
  ] as [number, number][]
).map(([a, b]) => [a * RAD, b * RAD] as const);

export interface HandShape {
  /** Where each chain leaves the palm: 5 x 3 metres, right hand. */
  base: Float64Array;
  /** Length of the three bones of each chain: 5 x 3 metres. */
  bones: Float64Array;
}

// Average of the metric landmarks that the hand model reports for real hands.
export function defaultShape(): HandShape {
  return {
    base: Float64Array.of(
      ...[-0.0285, 0.0265, -0.0125],
      ...[-0.0305, 0.095, 0.0],
      ...[-0.0065, 0.0965, 0.0035],
      ...[0.0165, 0.0905, 0.0015],
      ...[0.0375, 0.0765, -0.0055],
    ),
    bones: Float64Array.of(
      ...[0.0345, 0.035, 0.031],
      ...[0.0315, 0.0225, 0.0255],
      ...[0.0365, 0.0275, 0.028],
      ...[0.0315, 0.0255, 0.026],
      ...[0.0225, 0.0205, 0.019],
    ),
  };
}

/** Rows of a rotation about z, then y. */
function fan(z: number, y: number) {
  const a = z * RAD;
  const b = y * RAD;
  const rz = [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];
  const ry = [Math.cos(b), 0, Math.sin(b), 0, 1, 0, -Math.sin(b), 0, Math.cos(b)];
  const m = new Array<number>(9).fill(0);
  matMul(m, 0, rz, 0, ry, 0);
  return m;
}

/** Column axes of the relaxed thumb: x is its hinge, y runs along the bone, z leaves the nail. */
function thumbRest() {
  const y = unit([-0.62, 0.66, -0.42]);
  const nail = [-0.74, -0.31, 0.6];
  const x = unit(cross(y, nail));
  const z = cross(x, y);
  return [x[0]!, y[0]!, z[0]!, x[1]!, y[1]!, z[1]!, x[2]!, y[2]!, z[2]!];
}
const cross = (a: number[], b: number[]) => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];
const unit = (v: number[]) => v.map((e) => e / Math.hypot(...v));

/** Resting orientation of each chain in the palm of a right hand, 5 row-major matrices. */
const REST = Float64Array.from([thumbRest(), fan(4, -4), fan(0, 0), fan(-5, 7), fan(-11, 14)].flat());

/** The same for a left hand: conjugate by the mirror diag(-1, 1, 1). */
const REST_MIRRORED = REST.map((v, i) => {
  const r = Math.floor((i % 9) / 3);
  const c = i % 3;
  return (r === 0) !== (c === 0) ? -v : v;
});

const turnX = (m: Float64Array, a: number) => {
  const s = Math.sin(a);
  const c = Math.cos(a);
  m[0] = 1;
  m[1] = m[2] = m[3] = m[6] = 0;
  m[4] = m[8] = c;
  m[5] = -s;
  m[7] = s;
};
const turnZ = (m: Float64Array, a: number) => {
  const s = Math.sin(a);
  const c = Math.cos(a);
  m[8] = 1;
  m[2] = m[5] = m[6] = m[7] = 0;
  m[0] = m[4] = c;
  m[1] = -s;
  m[3] = s;
};
const turnY = (m: Float64Array, a: number) => {
  const s = Math.sin(a);
  const c = Math.cos(a);
  m[4] = 1;
  m[1] = m[3] = m[5] = m[7] = 0;
  m[0] = m[8] = c;
  m[2] = s;
  m[6] = -s;
};

/** Forward kinematics. Reused between frames; read the results from its fields. */
export class HandKinematics {
  /** 21 x 3 joint positions in camera space, metres. */
  readonly joints = new Float64Array(JOINTS * 3);
  /** Orientation of the palm, then of the 15 finger bones: 16 row-major matrices. */
  readonly frames = new Float64Array(16 * 9);
  /** World axis and pivot of every angle. */
  readonly axes = new Float64Array(ANGLES * 3);
  readonly pivots = new Float64Array(ANGLES * 3);
  private readonly a = new Float64Array(9);
  private readonly b = new Float64Array(9);
  private readonly t = new Float64Array(9);

  /** `rot` is the palm orientation (row-major 3x3), `pos` the wrist, both in camera space. */
  update(shape: HandShape, chirality: number, pos: Vec, rot: Vec, angles: Vec) {
    const { joints, frames, a, b, t } = this;
    const rest = chirality > 0 ? REST : REST_MIRRORED;
    for (let i = 0; i < 9; i++) frames[i] = rot[i]!;
    joints[0] = pos[0]!;
    joints[1] = pos[1]!;
    joints[2] = pos[2]!;
    for (let f = 0; f < CHAINS; f++) {
      const j = CHAIN_START[f]!;
      const k = ANGLE_START[f]!;
      const bx = shape.base[f * 3]! * chirality;
      const by = shape.base[f * 3 + 1]!;
      const bz = shape.base[f * 3 + 2]!;
      let px = pos[0]! + rot[0]! * bx + rot[1]! * by + rot[2]! * bz;
      let py = pos[1]! + rot[3]! * bx + rot[4]! * by + rot[5]! * bz;
      let pz = pos[2]! + rot[6]! * bx + rot[7]! * by + rot[8]! * bz;
      joints[j * 3] = px;
      joints[j * 3 + 1] = py;
      joints[j * 3 + 2] = pz;

      matMul(a, 0, rot, 0, rest, f * 9);
      this.axis(k, a, 2, chirality, px, py, pz);
      turnZ(t, chirality * angles[k]!);
      matMul(b, 0, a, 0, t, 0);
      this.axis(k + 1, b, 0, -1, px, py, pz);
      turnX(t, -angles[k + 1]!);
      const first = (1 + f * 3) * 9;
      let n = k + 2;
      if (f === 0) {
        matMul(a, 0, b, 0, t, 0);
        this.axis(n, a, 1, chirality, px, py, pz);
        turnY(t, chirality * angles[n]!);
        matMul(frames, first, a, 0, t, 0);
        n++;
      } else matMul(frames, first, b, 0, t, 0);

      for (let s = 0; s < 3; s++) {
        const o = first + s * 9;
        if (s > 0) {
          this.axis(n, frames.subarray(o - 9, o), 0, -1, px, py, pz);
          turnX(t, -angles[n]!);
          matMul(frames, o, frames, o - 9, t, 0);
          n++;
        }
        const l = shape.bones[f * 3 + s]!;
        px += frames[o + 1]! * l;
        py += frames[o + 4]! * l;
        pz += frames[o + 7]! * l;
        const c = (j + s + 1) * 3;
        joints[c] = px;
        joints[c + 1] = py;
        joints[c + 2] = pz;
      }
    }
  }

  private axis(k: number, m: Float64Array, col: number, sign: number, x: number, y: number, z: number) {
    this.axes[k * 3] = m[col]! * sign;
    this.axes[k * 3 + 1] = m[3 + col]! * sign;
    this.axes[k * 3 + 2] = m[6 + col]! * sign;
    this.pivots[k * 3] = x;
    this.pivots[k * 3 + 1] = y;
    this.pivots[k * 3 + 2] = z;
  }
}
