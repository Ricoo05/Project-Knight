// Places the rigid parts of the gauntlet on a tracked hand.

import { CHAIN_START, defaultShape, HandKinematics, type HandShape } from '../core/hand-model.ts';
import type { HandPose } from '../core/hand-solver.ts';
import { clamp, matFromQ, type Vec } from '../core/math.ts';

/** forearm, wrist, palm, then three bones for each finger: the order used in the model file. */
export const SEGMENTS = 18;
const MODEL = defaultShape();
const MODEL_WIDTH = MODEL.base[12]! - MODEL.base[3]!;
const MODEL_LENGTH = MODEL.base[7]!;
/** The palm's lens, in palm coordinates (metres). */
const LENS = [0.0015, 0.047, -0.0195];
/** The network marks the middle of the fingertip. The finger goes on for a few more millimetres. */
const TIP = 0.006;
/** The wrist bends about this far, in radians. Anything beyond is a mistaken elbow. */
const WRIST_LIMIT = 1.15;

export class HandRig {
  readonly kin = new HandKinematics();
  /** 18 column-major 4x4 matrices for the mirrored-by-chirality parent. */
  readonly segments = new Float32Array(SEGMENTS * 16);
  /** Unit vector from the wrist to the elbow. */
  readonly arm = Float64Array.of(0, -1, 0);
  readonly lens = new Float64Array(3);
  /** Unit vector out of the palm side. */
  readonly facing = new Float64Array(3);
  chirality: 1 | -1 = 1;
  /** Size of this hand relative to the model. */
  scale = 1;
  private readonly rot = new Float64Array(9);
  private readonly forearm = new Float64Array(9);
  private readonly middle = new Float64Array(9);
  private armKnown = false;

  reset() {
    this.armKnown = false;
  }

  /** `elbow` is the seen direction from the wrist to the elbow, or null. `dt` in milliseconds. */
  update(pose: HandPose, shape: HandShape, chirality: 1 | -1, elbow: Vec | null, dt: number, fit = 1) {
    const { kin, rot, lens, facing } = this;
    this.chirality = chirality;
    matFromQ(rot, pose.rotation);
    kin.update(shape, chirality, pose.position, rot, pose.angles);

    const wide = (shape.base[12]! - shape.base[3]!) / MODEL_WIDTH;
    const long = shape.base[7]! / MODEL_LENGTH;
    const size = ((wide + long) / 2) * fit;
    this.scale = size;
    this.place(2, kin.frames, 0, pose.position, 0, wide * fit, long, size);
    for (let f = 0; f < 5; f++) {
      for (let s = 0; s < 3; s++) {
        const b = f * 3 + s;
        this.place(
          3 + b,
          kin.frames,
          (1 + b) * 9,
          kin.joints,
          (CHAIN_START[f]! + s) * 3,
          size,
          (shape.bones[b]! + (s === 2 ? TIP : 0)) / MODEL.bones[b]!,
          size,
        );
      }
    }
    this.followElbow(elbow, dt);
    this.frameAlong(this.forearm, -this.arm[0]!, -this.arm[1]!, -this.arm[2]!);
    this.place(0, this.forearm, 0, pose.position, 0, size, size, size);
    this.frameAlong(this.middle, rot[1]! - this.arm[0]!, rot[4]! - this.arm[1]!, rot[7]! - this.arm[2]!);
    this.place(1, this.middle, 0, pose.position, 0, size, size, size);

    for (let i = 0; i < 3; i++) {
      lens[i] =
        pose.position[i]! +
        rot[i * 3]! * LENS[0]! * wide * chirality +
        rot[i * 3 + 1]! * LENS[1]! * long +
        rot[i * 3 + 2]! * LENS[2]! * size;
      facing[i] = -rot[i * 3 + 2]!;
    }
  }

  /** Brings the whole hand `k` times as close to the camera. On screen nothing moves: it is smaller by as much. */
  approach(k: number) {
    const { segments, lens } = this;
    const { joints } = this.kin;
    for (let i = 0; i < segments.length; i++) if (i % 4 < 3) segments[i] = segments[i]! * k;
    for (let i = 0; i < joints.length; i++) joints[i] = joints[i]! * k;
    for (let i = 0; i < 3; i++) lens[i] = lens[i]! * k;
    this.scale *= k;
  }

  private followElbow(elbow: Vec | null, dt: number) {
    const { arm, rot } = this;
    // Without a visible elbow the forearm continues the hand and hangs down a little.
    let x = elbow ? elbow[0]! : -rot[1]! * 0.8;
    let y = elbow ? elbow[1]! : -rot[4]! * 0.8 - 0.35;
    let z = elbow ? elbow[2]! : -rot[7]! * 0.8;
    const n = Math.hypot(x, y, z) || 1;
    x /= n;
    y /= n;
    z /= n;
    // Keep it within the reach of a wrist.
    const cos = -(x * rot[1]! + y * rot[4]! + z * rot[7]!);
    const angle = Math.acos(clamp(cos, -1, 1));
    if (angle > WRIST_LIMIT) {
      const t = WRIST_LIMIT / angle;
      const s = Math.sin(angle) || 1;
      const a = Math.sin((1 - t) * angle) / s;
      const b = Math.sin(t * angle) / s;
      x = -rot[1]! * a + x * b;
      y = -rot[4]! * a + y * b;
      z = -rot[7]! * a + z * b;
    }
    const k = this.armKnown ? 1 - Math.exp(-dt / 90) : 1;
    this.armKnown = true;
    arm[0] = arm[0]! + (x - arm[0]!) * k;
    arm[1] = arm[1]! + (y - arm[1]!) * k;
    arm[2] = arm[2]! + (z - arm[2]!) * k;
    const m = Math.hypot(arm[0]!, arm[1]!, arm[2]!) || 1;
    for (let i = 0; i < 3; i++) arm[i] = arm[i]! / m;
  }

  /** A rotation whose y axis points along the given direction and whose x axis stays close to the palm's. */
  private frameAlong(out: Float64Array, yx: number, yy: number, yz: number) {
    const { rot } = this;
    const n = Math.hypot(yx, yy, yz) || 1;
    yx /= n;
    yy /= n;
    yz /= n;
    let xx = rot[0]!;
    let xy = rot[3]!;
    let xz = rot[6]!;
    const d = xx * yx + xy * yy + xz * yz;
    xx -= d * yx;
    xy -= d * yy;
    xz -= d * yz;
    const m = Math.hypot(xx, xy, xz) || 1;
    xx /= m;
    xy /= m;
    xz /= m;
    out[0] = xx;
    out[3] = xy;
    out[6] = xz;
    out[1] = yx;
    out[4] = yy;
    out[7] = yz;
    out[2] = xy * yz - xz * yy;
    out[5] = xz * yx - xx * yz;
    out[8] = xx * yy - xy * yx;
  }

  private place(
    i: number,
    m: Float64Array,
    o: number,
    p: Vec,
    q: number,
    sx: number,
    sy: number,
    sz: number,
  ) {
    const { segments, chirality: c } = this;
    const k = i * 16;
    segments[k] = m[o]! * sx;
    segments[k + 1] = m[o + 3]! * sx * c;
    segments[k + 2] = m[o + 6]! * sx * c;
    segments[k + 3] = 0;
    segments[k + 4] = m[o + 1]! * sy * c;
    segments[k + 5] = m[o + 4]! * sy;
    segments[k + 6] = m[o + 7]! * sy;
    segments[k + 7] = 0;
    segments[k + 8] = m[o + 2]! * sz * c;
    segments[k + 9] = m[o + 5]! * sz;
    segments[k + 10] = m[o + 8]! * sz;
    segments[k + 11] = 0;
    segments[k + 12] = p[q]! * c;
    segments[k + 13] = p[q + 1]!;
    segments[k + 14] = p[q + 2]!;
    segments[k + 15] = 1;
  }
}
