// Smoothing and prediction.
//
// Every tracked quantity is a position, a velocity and an acceleration that fades out by itself (the Singer
// model from radar tracking, which suits reaching arms well). While a hand is still the filter trusts itself and
// removes jitter. When a sample disagrees with the forecast by more than noise can explain, that same sample
// opens the filter, so fast movement passes with almost no lag. The constants were found by a search on
// synthetic reaching movement; `npm run bench` shows what they achieve.

import { qDelta, qExp, qMul, qNormalize, smoothstep, type Vec } from './math.ts';

export interface Tuning {
  /** Standard deviation of the measurement noise of each dimension. */
  noise: readonly number[];
  /** How much the acceleration may wander per root second: at rest, and in full motion. */
  calm: number;
  agile: number;
}

/** Accelerations of an arm last about this long, in seconds. */
const EFFORT = 0.13;
/** Surprise, in units of what noise explains, where the filter starts to open and where it is fully open. */
const OPENS = 5;
const FULLY = 12;
const CLOSES = 0.2;

/** Distance that a unit of fading acceleration adds within dt. */
const push = (dt: number) => EFFORT * EFFORT * (dt / EFFORT - 1 + Math.exp(-dt / EFFORT));

/** Uncertainty, velocity and acceleration. The owner keeps the position, so rotations can use it too. */
export class MotionFilter {
  readonly rate: Float64Array;
  readonly effort: Float64Array;
  /** 0 when the hand is still, 1 in fast motion. */
  open = 1;
  private readonly tuning: Tuning;
  private readonly size: number;
  private readonly r: Float64Array;
  private readonly p: Float64Array;
  private readonly next: Float64Array;

  constructor(tuning: Tuning) {
    this.tuning = tuning;
    this.size = tuning.noise.length;
    this.r = Float64Array.from(tuning.noise, (n) => n * n);
    this.rate = new Float64Array(this.size);
    this.effort = new Float64Array(this.size);
    this.p = new Float64Array(this.size * 6);
    this.next = new Float64Array(this.size * 6);
    this.reset();
  }

  reset() {
    this.rate.fill(0);
    this.effort.fill(0);
    this.p.fill(0);
    this.open = 1;
    for (let d = 0; d < this.size; d++) {
      // Speed and acceleration of a new hand are unknown: allow anything an arm can do.
      this.p[d * 6] = this.r[d]!;
      this.p[d * 6 + 3] = this.r[d]! * 400 ** 2;
      this.p[d * 6 + 5] = this.r[d]! * 3000 ** 2;
    }
  }

  /** Moves the mean forward and returns the travelled distance of dimension `d`. */
  advance(d: number, dt: number) {
    const e = Math.exp(-dt / EFFORT);
    const a = this.effort[d]!;
    const travel = this.rate[d]! * dt + a * push(dt);
    this.rate[d] = this.rate[d]! + a * EFFORT * (1 - e);
    this.effort[d] = a * e;
    return travel;
  }

  /**
   * Weighs a new sample. `surprise` is measured minus forecast and is replaced by the share of it that should
   * be added to the position.
   */
  correct(dt: number, surprise: Vec) {
    const { p, r, next, rate, effort, size, tuning } = this;
    const calm = tuning.calm ** 2;
    this.grow(dt, calm);
    let score = 0;
    for (let d = 0; d < size; d++) score += surprise[d]! ** 2 / (next[d * 6]! + r[d]!) / size;
    this.open = Math.max(smoothstep(OPENS, FULLY, score), this.open * Math.exp(-dt / CLOSES));
    if (this.open > 0.001) this.grow(dt, calm * (tuning.agile / tuning.calm) ** (2 * this.open));
    for (let d = 0; d < size; d++) {
      const o = d * 6;
      const p0 = next[o]!;
      const p1 = next[o + 1]!;
      const p2 = next[o + 2]!;
      const s = 1 / (p0 + r[d]!);
      const y = surprise[d]!;
      rate[d] = rate[d]! + p1 * s * y;
      effort[d] = effort[d]! + p2 * s * y;
      surprise[d] = p0 * s * y;
      p[o] = p0 - p0 * p0 * s;
      p[o + 1] = p1 - p0 * p1 * s;
      p[o + 2] = p2 - p0 * p2 * s;
      p[o + 3] = next[o + 3]! - p1 * p1 * s;
      p[o + 4] = next[o + 4]! - p1 * p2 * s;
      p[o + 5] = next[o + 5]! - p2 * p2 * s;
    }
  }

  /** next = F p F' + Q. Each 3x3 covariance is stored as xx, xv, xa, vv, va, aa. */
  private grow(dt: number, q: number) {
    const { p, next, size } = this;
    const e = Math.exp(-dt / EFFORT);
    const f = push(dt);
    const g = EFFORT * (1 - e);
    const q5 = (q * dt ** 5) / 20;
    const q4 = (q * dt ** 4) / 8;
    const q3 = (q * dt ** 3) / 6;
    const q2 = (q * dt * dt) / 2;
    for (let o = 0; o < size * 6; o += 6) {
      const xx = p[o]!;
      const xv = p[o + 1]!;
      const xa = p[o + 2]!;
      const vv = p[o + 3]!;
      const va = p[o + 4]!;
      const aa = p[o + 5]!;
      const a = xv + dt * vv + f * va;
      const b = xa + dt * va + f * aa;
      const c = va + g * aa;
      next[o] = xx + dt * xv + f * xa + dt * a + f * b + q5;
      next[o + 1] = a + g * b + q4;
      next[o + 2] = b * e + q3;
      next[o + 3] = vv + g * va + g * c + q3 * 2;
      next[o + 4] = c * e + q2;
      next[o + 5] = aa * e * e + q * dt;
    }
  }
}

// Forecasts for the screen are more careful than the filter's own: movement fades out when no new sample
// confirms it, so a forecast can never run away.
const COAST = 0.19;
const TRUST = 0.6;
/** Time constant for hiding the small step between an old forecast and a new measurement. */
const HEAL = 0.033;

const horizon = (age: number) => (age <= 0 ? age : COAST * (1 - Math.exp(-age / COAST)));

/** Travel of dimension `d` from the last sample to `age` seconds later, as shown on screen. */
const outlook = (f: MotionFilter, d: number, age: number) => {
  const h = horizon(age);
  return f.rate[d]! * h + (h > 0 ? TRUST * f.effort[d]! * push(h) : 0);
};

abstract class Timed {
  readonly filter: MotionFilter;
  /** Capture time of the last sample, in milliseconds. */
  time = Number.NaN;
  protected shownAt = Number.NaN;
  protected readonly work: Float64Array;

  constructor(tuning: Tuning) {
    this.filter = new MotionFilter(tuning);
    this.work = new Float64Array(tuning.noise.length);
  }

  get started() {
    return !Number.isNaN(this.time);
  }

  reset() {
    this.time = this.shownAt = Number.NaN;
    this.filter.reset();
  }

  /** Seconds since the last sample, 0 to ignore the new one, or -1 to start over. */
  protected gap(time: number) {
    const dt = (time - this.time) / 1000;
    if (dt > 0.001 && dt < 0.26) return dt;
    return dt <= 0.001 && dt > -0.05 ? 0 : -1;
  }

  protected fade(time: number) {
    const dt = (time - this.shownAt) / 1000;
    this.shownAt = time;
    return Number.isNaN(dt) ? 0 : dt > 0 ? Math.exp(-dt / HEAL) : 1;
  }
}

/** A smoothed point that can be read for any moment. Times are in milliseconds and should increase. */
export class Smoothed extends Timed {
  readonly value: Float64Array;
  private readonly offset: Float64Array;

  constructor(tuning: Tuning) {
    super(tuning);
    this.value = new Float64Array(tuning.noise.length);
    this.offset = new Float64Array(tuning.noise.length);
  }

  override reset() {
    super.reset();
    this.offset.fill(0);
  }

  push(sample: Vec, time: number) {
    const { value, filter, work, offset } = this;
    const dt = this.gap(time);
    if (dt === 0) return;
    if (dt < 0) {
      this.reset();
      for (let d = 0; d < value.length; d++) value[d] = sample[d]!;
      this.time = time;
      return;
    }
    // What is on screen must stay continuous: remember the step and let `read` fade it out.
    const seen = !Number.isNaN(this.shownAt);
    const age = (this.shownAt - this.time) / 1000;
    if (seen)
      for (let d = 0; d < value.length; d++) offset[d] = offset[d]! + value[d]! + outlook(filter, d, age);
    for (let d = 0; d < value.length; d++) {
      value[d] = value[d]! + filter.advance(d, dt);
      work[d] = sample[d]! - value[d]!;
    }
    filter.correct(dt, work);
    for (let d = 0; d < value.length; d++) {
      value[d] = value[d]! + work[d]!;
      if (seen) offset[d] = offset[d]! - value[d]! - outlook(filter, d, age - dt);
    }
    this.time = time;
  }

  read(time: number, out: Vec) {
    const age = (time - this.time) / 1000;
    const keep = this.fade(time);
    for (let d = 0; d < this.value.length; d++) {
      this.offset[d] = this.offset[d]! * keep;
      out[d] = this.value[d]! + outlook(this.filter, d, age) + this.offset[d]!;
    }
    return out;
  }
}

/** The same for an orientation. Noise, speed and corrections are rotation vectors in the camera frame. */
export class SmoothedTurn extends Timed {
  readonly value = Float64Array.of(0, 0, 0, 1);
  private readonly offset = new Float64Array(3);
  private readonly turn = new Float64Array(4);
  private readonly shown = new Float64Array(4);

  override reset() {
    super.reset();
    this.offset.fill(0);
  }

  private rotate(x: number, y: number, z: number, out: Vec, from: Vec) {
    qExp(this.turn, x, y, z);
    return qNormalize(qMul(out, this.turn, from));
  }

  private forecast(age: number, out: Vec) {
    const f = this.filter;
    return this.rotate(outlook(f, 0, age), outlook(f, 1, age), outlook(f, 2, age), out, this.value);
  }

  push(sample: Vec, time: number) {
    const { value, filter, work, offset } = this;
    const dt = this.gap(time);
    if (dt === 0) return;
    if (dt < 0) {
      this.reset();
      value.set(sample as Float64Array);
      this.time = time;
      return;
    }
    const seen = !Number.isNaN(this.shownAt);
    const age = (this.shownAt - this.time) / 1000;
    if (seen) {
      this.forecast(age, this.shown);
      this.rotate(offset[0]!, offset[1]!, offset[2]!, this.shown, this.shown.slice());
    }
    this.rotate(filter.advance(0, dt), filter.advance(1, dt), filter.advance(2, dt), value, value.slice());
    qDelta(work, value, sample);
    filter.correct(dt, work);
    this.rotate(work[0]!, work[1]!, work[2]!, value, value.slice());
    this.time = time;
    if (seen) {
      const now = new Float64Array(4);
      this.forecast(age - dt, now);
      qDelta(offset, now, this.shown);
    }
  }

  read(time: number, out: Vec) {
    const keep = this.fade(time);
    for (let d = 0; d < 3; d++) this.offset[d] = this.offset[d]! * keep;
    this.forecast((time - this.time) / 1000, this.shown);
    return this.rotate(this.offset[0]!, this.offset[1]!, this.offset[2]!, out, this.shown);
  }
}
