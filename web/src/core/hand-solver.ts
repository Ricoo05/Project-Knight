// Fits the articulated hand to one camera frame.
//
// The network gives two estimates per joint: a precise position in the image and a rough metric position with
// noisy depth. Drawing a glove from either one directly makes bones stretch and fingers wobble. This solver
// finds the pose of a hand with fixed bone lengths and human joint limits that explains both, by damped least
// squares (Levenberg-Marquardt) with analytic derivatives. It takes a fraction of a millisecond.

import {
  ANGLE_START,
  ANGLES,
  CHAIN_START,
  CHAINS,
  defaultShape,
  HandKinematics,
  type HandShape,
  JOINTS,
  LIMITS,
} from './hand-model.ts';
import { clamp, matFromQ, matMul, qExp, qFromMat, type Vec } from './math.ts';

export interface HandObservation {
  /** Joint positions on the image plane at distance 1 from the camera: 21 x (x right, y up). */
  rays: Vec;
  /** Metric joint positions along the camera axes: 21 x (x right, y up, z towards the viewer). */
  world: Vec;
  /** 1 for a hand shaped like a right hand in this image, -1 for a left one. */
  chirality: 1 | -1;
}

export interface HandPose {
  /** Wrist in camera space, metres. The camera looks along -z. */
  position: Float64Array;
  rotation: Float64Array;
  angles: Float64Array;
  /** Root mean square distance between fitted and observed joints, in millimetres at the hand. */
  error: number;
}

const N = 6 + ANGLES;
const SIZE = 0.1;
// Weights of the residuals. A unit is one SIZE, about the length of a palm.
const IMAGE = 1;
const METRIC_XY = 0.12;
const METRIC_Z = 0.3;
const LIMIT = 1.5;
const FOLLOW = 0.05;
const COUPLING = 0.1;
/** Pull towards the relaxed value, for the angles that images show poorly. */
const RELAX = Float64Array.from({ length: ANGLES }, (_, k) =>
  k === 2 ? 0.16 : k < 5 ? 0.03 : (k - 5) % 4 === 0 ? 0.07 : 0.012,
);
const RESTING = Float64Array.from({ length: ANGLES }, (_, k) =>
  k < 5 ? [0, 0.1, 0, 0.2, 0.2][k]! : [0, 0.25, 0.3, 0.18][(k - 5) % 4]!,
);

export class HandSolver {
  readonly shape: HandShape = defaultShape();
  private readonly initial: HandShape = defaultShape();
  private readonly kin = new HandKinematics();
  private readonly metric = new Float64Array(JOINTS * 3);
  private readonly pos = new Float64Array(3);
  private readonly rot = new Float64Array(9);
  private readonly ang = new Float64Array(ANGLES);
  private readonly goal = new Float64Array(ANGLES);
  private readonly hess = new Float64Array(N * N);
  private readonly work = new Float64Array(N * N);
  private readonly grad = new Float64Array(N);
  private readonly step = new Float64Array(N);
  private readonly rows = new Float64Array(5 * 11);
  private readonly col = new Int32Array(11);
  private readonly q = new Float64Array(4);
  private readonly m = new Float64Array(9);
  private readonly n = new Float64Array(9);
  private hasPrior = false;
  private samples = 0;

  /** Fits one observation. `prior` is the pose expected at this moment, or null for a new hand. */
  solve(obs: HandObservation, prior: HandPose | null): HandPose {
    this.prepare(obs);
    this.hasPrior = false;
    this.guess(obs);
    let cost = this.evaluate(obs, false);
    if (prior) {
      const { pos, rot, ang } = this;
      const saved = [pos.slice(), rot.slice(), ang.slice()] as const;
      pos.set(prior.position);
      matFromQ(rot, prior.rotation);
      ang.set(prior.angles);
      const warm = this.evaluate(obs, false);
      if (warm < cost * 1.5) cost = warm;
      else {
        pos.set(saved[0]);
        rot.set(saved[1]);
        ang.set(saved[2]);
      }
      this.goal.set(prior.angles);
      this.hasPrior = true;
    }
    this.refine(obs);
    this.kin.update(this.shape, obs.chirality, this.pos, this.rot, this.ang);
    const error = this.imageError(obs);
    if (error < 6) this.learnShape(obs.chirality);
    const rotation = new Float64Array(4);
    qFromMat(rotation, this.rot);
    return { position: this.pos.slice(), rotation, angles: this.ang.slice(), error };
  }

  /** Puts the metric landmarks in camera axes, relative to the wrist and at the size of our hand. */
  private prepare({ rays, world }: HandObservation) {
    // The network sees a crop, so its idea of "straight ahead" is the ray through the palm.
    let u = 0;
    let v = 0;
    for (const i of [0, 5, 9, 13, 17]) {
      u += rays[i * 2]! / 5;
      v += rays[i * 2 + 1]! / 5;
    }
    const off = Math.hypot(u, v);
    const angle = Math.atan(off);
    qExp(this.q, off > 1e-6 ? (v / off) * angle : 0, off > 1e-6 ? (-u / off) * angle : 0, 0);
    const r = matFromQ(this.m, this.q);
    let size = 0;
    let mine = 0;
    const { base } = this.shape;
    for (let f = 1; f < CHAINS; f++) {
      const j = CHAIN_START[f]!;
      size += Math.hypot(
        world[j * 3]! - world[0]!,
        world[j * 3 + 1]! - world[1]!,
        world[j * 3 + 2]! - world[2]!,
      );
      mine += Math.hypot(base[f * 3]!, base[f * 3 + 1]!, base[f * 3 + 2]!);
    }
    const k = clamp(mine / Math.max(size, 1e-6), 0.5, 2.5);
    for (let i = 0; i < JOINTS; i++) {
      const x = (world[i * 3]! - world[0]!) * k;
      const y = (world[i * 3 + 1]! - world[1]!) * k;
      const z = (world[i * 3 + 2]! - world[2]!) * k;
      this.metric[i * 3] = r[0]! * x + r[1]! * y + r[2]! * z;
      this.metric[i * 3 + 1] = r[3]! * x + r[4]! * y + r[5]! * z;
      this.metric[i * 3 + 2] = r[6]! * x + r[7]! * y + r[8]! * z;
    }
  }

  /** A direct estimate from the metric landmarks alone. */
  private guess(obs: HandObservation) {
    const { metric: w, shape, ang, rot, pos, kin } = this;
    const c = obs.chirality;
    const b = shape.base;
    this.frame(
      this.m,
      w[27]! + w[39]!,
      w[28]! + w[40]!,
      w[29]! + w[41]!,
      w[51]! - w[15]!,
      w[52]! - w[16]!,
      w[53]! - w[17]!,
    );
    this.frame(
      this.n,
      (b[6]! + b[9]!) * c,
      b[7]! + b[10]!,
      b[8]! + b[11]!,
      (b[12]! - b[3]!) * c,
      b[13]! - b[4]!,
      b[14]! - b[5]!,
    );
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        rot[i * 3 + j] =
          this.m[i * 3]! * this.n[j * 3]! +
          this.m[i * 3 + 1]! * this.n[j * 3 + 1]! +
          this.m[i * 3 + 2]! * this.n[j * 3 + 2]!;

    pos.fill(0);
    ang.fill(0);
    kin.update(shape, c, pos, rot, ang);
    for (let f = 0; f < CHAINS; f++) {
      const j = CHAIN_START[f]!;
      const k = ANGLE_START[f]!;
      const fr = (1 + f * 3) * 9;
      const F = kin.frames;
      const d = [0, 1, 2].map((s) => {
        const x = w[(j + s + 1) * 3]! - w[(j + s) * 3]!;
        const y = w[(j + s + 1) * 3 + 1]! - w[(j + s) * 3 + 1]!;
        const z = w[(j + s + 1) * 3 + 2]! - w[(j + s) * 3 + 2]!;
        const l = Math.hypot(x, y, z) || 1;
        return [x / l, y / l, z / l] as const;
      });
      const [x, y, z] = d[0]!;
      const lx = F[fr]! * x + F[fr + 3]! * y + F[fr + 6]! * z;
      const ly = F[fr + 1]! * x + F[fr + 4]! * y + F[fr + 7]! * z;
      const lz = F[fr + 2]! * x + F[fr + 5]! * y + F[fr + 8]! * z;
      const bend = (p: readonly number[], q: readonly number[]) =>
        Math.acos(clamp(p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!, -1, 1));
      const set = (i: number, v: number) => {
        ang[i] = clamp(v, LIMITS[i]![0], LIMITS[i]![1]);
      };
      set(k, Math.atan2(-lx * c, Math.abs(ly) + 0.15));
      set(k + 1, Math.atan2(-lz, ly));
      const n = f === 0 ? k + 3 : k + 2;
      set(n, bend(d[0]!, d[1]!));
      set(n + 1, bend(d[1]!, d[2]!));
    }

    // With orientation and angles fixed, the wrist position is a linear least squares problem.
    kin.update(shape, c, pos, rot, ang);
    const { rays } = obs;
    let su = 0;
    let sv = 0;
    let sq = 0;
    let sa = 0;
    let sb = 0;
    let sc = 0;
    for (let i = 0; i < JOINTS; i++) {
      const u = rays[i * 2]!;
      const v = rays[i * 2 + 1]!;
      const p = -kin.joints[i * 3]! - u * kin.joints[i * 3 + 2]!;
      const q = -kin.joints[i * 3 + 1]! - v * kin.joints[i * 3 + 2]!;
      su += u;
      sv += v;
      sq += u * u + v * v;
      sa += p;
      sb += q;
      sc += u * p + v * q;
    }
    const z = (sc - (su * sa + sv * sb) / JOINTS) / Math.max(1e-9, sq - (su * su + sv * sv) / JOINTS);
    pos[2] = clamp(z, -4, -0.09);
    pos[0] = (sa - su * pos[2]) / JOINTS;
    pos[1] = (sb - sv * pos[2]) / JOINTS;
  }

  /** Column axes from a rough y direction and a rough x direction. */
  private frame(m: Float64Array, yx: number, yy: number, yz: number, xx: number, xy: number, xz: number) {
    const l = 1 / (Math.hypot(yx, yy, yz) || 1);
    const y0 = yx * l;
    const y1 = yy * l;
    const y2 = yz * l;
    const d = xx * y0 + xy * y1 + xz * y2;
    let x0 = xx - d * y0;
    let x1 = xy - d * y1;
    let x2 = xz - d * y2;
    const n = 1 / (Math.hypot(x0, x1, x2) || 1);
    x0 *= n;
    x1 *= n;
    x2 *= n;
    m[0] = x0;
    m[3] = x1;
    m[6] = x2;
    m[1] = y0;
    m[4] = y1;
    m[7] = y2;
    m[2] = x1 * y2 - x2 * y1;
    m[5] = x2 * y0 - x0 * y2;
    m[8] = x0 * y1 - x1 * y0;
  }

  private refine(obs: HandObservation) {
    const { pos, rot, ang, step, m, q } = this;
    const oldPos = pos.slice();
    const oldRot = rot.slice();
    const oldAng = ang.slice();
    let damping = 1e-3;
    let cost = this.evaluate(obs, true);
    for (let i = 0; i < 8; i++) {
      if (!this.solveStep(damping)) {
        damping *= 10;
        continue;
      }
      oldPos.set(pos);
      oldRot.set(rot);
      oldAng.set(ang);
      for (let a = 0; a < 3; a++) pos[a] = pos[a]! + clamp(step[a]!, -0.15, 0.15);
      pos[2] = Math.min(pos[2]!, -0.07);
      matFromQ(
        m,
        qExp(q, clamp(step[3]!, -0.7, 0.7), clamp(step[4]!, -0.7, 0.7), clamp(step[5]!, -0.7, 0.7)),
      );
      matMul(rot, 0, m, 0, oldRot, 0);
      for (let k = 0; k < ANGLES; k++) ang[k] = oldAng[k]! + clamp(step[6 + k]!, -0.6, 0.6);
      const next = this.evaluate(obs, false);
      if (next < cost) {
        const gain = (cost - next) / cost;
        damping = Math.max(1e-5, damping * 0.25);
        cost = this.evaluate(obs, true);
        if (gain < 2e-3) break;
      } else {
        pos.set(oldPos);
        rot.set(oldRot);
        ang.set(oldAng);
        damping *= 8;
        if (damping > 1e4) break;
      }
    }
  }

  /** Sum of squared residuals. With `derive`, also builds the normal equations. */
  private evaluate(obs: HandObservation, derive: boolean): number {
    const { kin, pos, rot, ang, metric, hess, grad, rows, col, goal } = this;
    const { rays } = obs;
    kin.update(this.shape, obs.chirality, pos, rot, ang);
    if (derive) {
      hess.fill(0);
      grad.fill(0);
    }
    const depth = Math.max(0.07, -pos[2]!);
    const scale = (IMAGE * depth) / SIZE;
    const wxy = METRIC_XY / SIZE;
    const wz = METRIC_Z / SIZE;
    const { joints, axes, pivots } = kin;
    let cost = 0;
    for (let i = 0; i < JOINTS; i++) {
      const X = joints[i * 3]!;
      const Y = joints[i * 3 + 1]!;
      const Z = Math.min(joints[i * 3 + 2]!, -0.03);
      const iz = -1 / Z;
      const rx = X - pos[0]!;
      const ry = Y - pos[1]!;
      const rz = Z - pos[2]!;
      const e0 = scale * (X * iz - rays[i * 2]!);
      const e1 = scale * (Y * iz - rays[i * 2 + 1]!);
      const e2 = wxy * (rx - metric[i * 3]!);
      const e3 = wxy * (ry - metric[i * 3 + 1]!);
      const e4 = wz * (rz - metric[i * 3 + 2]!);
      cost += e0 * e0 + e1 * e1 + e2 * e2 + e3 * e3 + e4 * e4;
      if (!derive) continue;

      const f = i === 0 ? 0 : (i - 1) >> 2;
      const seg = i === 0 ? 0 : (i - 1) & 3;
      const count = seg === 0 ? 0 : f === 0 ? seg + 2 : seg + 1;
      const width = 6 + count;
      for (let c = 0; c < width; c++) {
        let dx = 0;
        let dy = 0;
        let dz = 0;
        if (c < 3) {
          col[c] = c;
          if (c === 0) dx = 1;
          else if (c === 1) dy = 1;
          else dz = 1;
        } else if (c < 6) {
          col[c] = c;
          if (c === 3) {
            dy = -rz;
            dz = ry;
          } else if (c === 4) {
            dx = rz;
            dz = -rx;
          } else {
            dx = -ry;
            dy = rx;
          }
        } else {
          const k = ANGLE_START[f]! + c - 6;
          col[c] = 6 + k;
          const ax = axes[k * 3]!;
          const ay = axes[k * 3 + 1]!;
          const az = axes[k * 3 + 2]!;
          const px = X - pivots[k * 3]!;
          const py = Y - pivots[k * 3 + 1]!;
          const pz = Z - pivots[k * 3 + 2]!;
          dx = ay * pz - az * py;
          dy = az * px - ax * pz;
          dz = ax * py - ay * px;
        }
        rows[c] = scale * iz * (dx + X * iz * dz);
        rows[11 + c] = scale * iz * (dy + Y * iz * dz);
        const moves = c < 3 ? 0 : 1;
        rows[22 + c] = wxy * dx * moves;
        rows[33 + c] = wxy * dy * moves;
        rows[44 + c] = wz * dz * moves;
      }
      for (let a = 0; a < width; a++) {
        const r0 = rows[a]!;
        const r1 = rows[11 + a]!;
        const r2 = rows[22 + a]!;
        const r3 = rows[33 + a]!;
        const r4 = rows[44 + a]!;
        const at = col[a]!;
        grad[at] = grad[at]! + r0 * e0 + r1 * e1 + r2 * e2 + r3 * e3 + r4 * e4;
        for (let b = 0; b <= a; b++) {
          const h = at * N + col[b]!;
          hess[h] =
            hess[h]! +
            r0 * rows[b]! +
            r1 * rows[11 + b]! +
            r2 * rows[22 + b]! +
            r3 * rows[33 + b]! +
            r4 * rows[44 + b]!;
        }
      }
    }

    for (let k = 0; k < ANGLES; k++) {
      const v = ang[k]!;
      const [lo, hi] = LIMITS[k]!;
      cost += this.pull(k, RELAX[k]!, v - RESTING[k]!, derive);
      if (v < lo) cost += this.pull(k, LIMIT, v - lo, derive);
      else if (v > hi) cost += this.pull(k, LIMIT, v - hi, derive);
      if (this.hasPrior) cost += this.pull(k, FOLLOW, v - goal[k]!, derive);
    }
    // The two outer joints of a finger share a tendon and bend together.
    for (let f = 1; f < CHAINS; f++) {
      const pip = ANGLE_START[f]! + 2;
      const e = COUPLING * (ang[pip + 1]! - 0.55 * ang[pip]!);
      cost += e * e;
      if (!derive) continue;
      const i = 6 + pip;
      const a = -0.55 * COUPLING;
      hess[i * N + i] = hess[i * N + i]! + a * a;
      hess[(i + 1) * N + i + 1] = hess[(i + 1) * N + i + 1]! + COUPLING * COUPLING;
      hess[(i + 1) * N + i] = hess[(i + 1) * N + i]! + a * COUPLING;
      grad[i] = grad[i]! + a * e;
      grad[i + 1] = grad[i + 1]! + COUPLING * e;
    }
    return cost;
  }

  private pull(k: number, weight: number, off: number, derive: boolean) {
    const e = weight * off;
    if (derive) {
      const i = 6 + k;
      this.hess[i * N + i] = this.hess[i * N + i]! + weight * weight;
      this.grad[i] = this.grad[i]! + weight * e;
    }
    return e * e;
  }

  /** Cholesky solution of the damped normal equations. The lower triangle is filled. */
  private solveStep(damping: number): boolean {
    const { hess, work: l, grad, step } = this;
    for (let i = 0; i < N; i++) {
      for (let j = 0; j <= i; j++) {
        let s = hess[i * N + j]!;
        if (i === j) s += s * damping + 1e-7;
        for (let k = 0; k < j; k++) s -= l[i * N + k]! * l[j * N + k]!;
        if (i === j) {
          if (!(s > 0)) return false;
          l[i * N + i] = Math.sqrt(s);
        } else l[i * N + j] = s / l[j * N + j]!;
      }
    }
    for (let i = 0; i < N; i++) {
      let s = -grad[i]!;
      for (let k = 0; k < i; k++) s -= l[i * N + k]! * step[k]!;
      step[i] = s / l[i * N + i]!;
    }
    for (let i = N - 1; i >= 0; i--) {
      let s = step[i]!;
      for (let k = i + 1; k < N; k++) s -= l[k * N + i]! * step[k]!;
      step[i] = s / l[i * N + i]!;
    }
    return true;
  }

  private imageError({ rays }: HandObservation) {
    const { joints } = this.kin;
    let sum = 0;
    for (let i = 0; i < JOINTS; i++) {
      const z = -joints[i * 3 + 2]!;
      sum += (joints[i * 3]! / z - rays[i * 2]!) ** 2 + (joints[i * 3 + 1]! / z - rays[i * 2 + 1]!) ** 2;
    }
    return Math.sqrt(sum / JOINTS) * -this.pos[2]! * 1000;
  }

  /** Learns this person's proportions while they use the app. Nobody has to hold still for it. */
  private learnShape(chirality: number) {
    const { metric: w, shape, initial, rot } = this;
    const rate = Math.max(0.002, 0.04 / (1 + this.samples++ * 0.04));
    for (let f = 0; f < CHAINS; f++) {
      const j = CHAIN_START[f]! * 3;
      for (let a = 0; a < 3; a++) {
        const seen =
          (rot[a]! * w[j]! + rot[3 + a]! * w[j + 1]! + rot[6 + a]! * w[j + 2]!) * (a === 0 ? chirality : 1);
        const i = f * 3 + a;
        const home = initial.base[i]!;
        shape.base[i] = clamp(shape.base[i]! + (seen - shape.base[i]!) * rate, home - 0.008, home + 0.008);
      }
      for (let s = 0; s < 3; s++) {
        const a = j + s * 3;
        const seen = Math.hypot(w[a + 3]! - w[a]!, w[a + 4]! - w[a + 1]!, w[a + 5]! - w[a + 2]!);
        const i = f * 3 + s;
        const home = initial.bones[i]!;
        shape.bones[i] = clamp(shape.bones[i]! + (seen - shape.bones[i]!) * rate, home * 0.78, home * 1.28);
      }
    }
  }
}
