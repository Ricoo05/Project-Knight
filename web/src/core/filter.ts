// Smoothing and prediction.
//
// Every tracked quantity is a position, a velocity and an acceleration that fades out by itself (the Singer
// model from radar tracking, which suits reaching arms well). While a hand is still the filter trusts itself and
// removes jitter. When a sample disagrees with the forecast by more than noise can explain, that same sample
// opens the filter, so fast movement passes with almost no lag. The constants were found by a search on
// synthetic reaching movement; `npm run bench` shows what they achieve.

import { clamp, qDelta, qExp, qMul, qNormalize, smoothstep, type Vec } from './math.ts';

export interface Tuning {
  /** Standard deviation of the measurement noise of each dimension. */
  noise: readonly number[];
  /** How much the acceleration may wander per root second: at rest, and in full motion. */
  calm: number;
  agile: number;
  /** Opens only when two samples in a row disagree in the same way. For what the network gets wrong now and then. */
  patient?: boolean;
  /** Seconds in which the step to a new measurement is hidden, see `HEAL`. Longer is smoother and later. */
  heal?: number;
  /** Seconds after which a forecast that nothing confirms has come to rest. */
  coast?: number;
}

/** Accelerations of an arm last about this long, in seconds. */
const EFFORT = 0.13;
/** Surprise, in units of what noise explains, where the filter starts to open and where it is fully open. */
const OPENS = 5;
const FULLY = 12;
const CLOSES = 0.2;
/** What a patient filter makes of the first surprise. */
const HASTE = 0.2;

/** Distance that a unit of fading acceleration adds within dt. */
const push = (dt: number) => EFFORT * EFFORT * (dt / EFFORT - 1 + Math.exp(-dt / EFFORT));

/** Uncertainty, velocity and acceleration. The owner keeps the position, so rotations can use it too. */
export class MotionFilter {
  readonly rate: Float64Array;
  readonly effort: Float64Array;
  /** 0 when the hand is still, 1 in fast motion. */
  open = 1;
  readonly coast: number;
  private readonly tuning: Tuning;
  private readonly size: number;
  private readonly r: Float64Array;
  private readonly p: Float64Array;
  private readonly next: Float64Array;
  /** The surprise before this one. */
  private readonly former: Float64Array;

  constructor(tuning: Tuning) {
    this.tuning = tuning;
    this.coast = tuning.coast ?? COAST;
    this.size = tuning.noise.length;
    this.r = Float64Array.from(tuning.noise, (n) => n * n);
    this.rate = new Float64Array(this.size);
    this.effort = new Float64Array(this.size);
    this.p = new Float64Array(this.size * 6);
    this.next = new Float64Array(this.size * 6);
    this.former = new Float64Array(this.size);
    this.reset();
  }

  reset() {
    this.rate.fill(0);
    this.effort.fill(0);
    this.p.fill(0);
    this.former.fill(0);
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
   * be added to the position. `doubt` is how many times worse than usual this sample may be.
   */
  correct(dt: number, surprise: Vec, doubt = 1) {
    const { p, r, next, rate, effort, size, tuning, former } = this;
    const worse = doubt * doubt;
    const calm = tuning.calm ** 2;
    this.grow(dt, calm);
    let score = 0;
    let agree = 0;
    let before = 0;
    let after = 0;
    for (let d = 0; d < size; d++) {
      const y = surprise[d]!;
      score += y ** 2 / (next[d * 6]! + r[d]! * worse) / size;
      agree += (y * former[d]!) / r[d]!;
      before += former[d]! ** 2 / r[d]!;
      after += y ** 2 / r[d]!;
      former[d] = y;
    }
    // One wild sample is a mistake, two in the same direction are a movement.
    if (tuning.patient) score *= clamp(agree / Math.sqrt(before * after + 1e-12), HASTE, 1);
    this.open = Math.max(smoothstep(OPENS, FULLY, score), this.open * Math.exp(-dt / CLOSES));
    if (this.open > 0.001) this.grow(dt, calm * (tuning.agile / tuning.calm) ** (2 * this.open));
    for (let d = 0; d < size; d++) {
      const o = d * 6;
      const p0 = next[o]!;
      const p1 = next[o + 1]!;
      const p2 = next[o + 2]!;
      const s = 1 / (p0 + r[d]! * worse);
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
/**
 * A new measurement never agrees with the old forecast. The step in position and in speed is taken over by a
 * critically damped spring, so what is on screen has neither a jump nor a kink. This is its time constant at 30 samples
 * a second. A slower camera makes bigger steps, which take longer.
 */
const HEAL = 0.014;
const USUAL = 1 / 30;
const LONGEST = 0.045;
/** Something that comes back within this many milliseconds glides to where it is now. */
const RETURN = 1000;

const horizon = (age: number, coast: number) => (age <= 0 ? age : coast * (1 - Math.exp(-age / coast)));

/** Travel of dimension `d` from the last sample to `age` seconds later, as shown on screen. */
const outlook = (f: MotionFilter, d: number, age: number) => {
  const h = horizon(age, f.coast);
  return f.rate[d]! * h + (h > 0 ? TRUST * f.effort[d]! * push(h) : 0);
};

/** Speed of that forecast. */
const drift = (f: MotionFilter, d: number, age: number) => {
  if (age <= 0) return f.rate[d]!;
  const h = horizon(age, f.coast);
  return (
    Math.exp(-age / f.coast) * (f.rate[d]! + TRUST * f.effort[d]! * EFFORT * (1 - Math.exp(-h / EFFORT)))
  );
};

abstract class Timed {
  readonly filter: MotionFilter;
  /** Capture time of the last sample, in milliseconds. */
  time = Number.NaN;
  protected shownAt = Number.NaN;
  protected readonly work: Float64Array;
  /** What is shown minus the forecast, and how fast that changes. */
  protected readonly offset: Float64Array;
  protected readonly slide: Float64Array;
  private readonly heals: number;
  /** Seconds between samples, on average. */
  private every = 0;

  constructor(tuning: Tuning) {
    this.filter = new MotionFilter(tuning);
    this.heals = tuning.heal ?? HEAL;
    this.work = new Float64Array(tuning.noise.length);
    this.offset = new Float64Array(tuning.noise.length);
    this.slide = new Float64Array(tuning.noise.length);
  }

  get started() {
    return !Number.isNaN(this.time);
  }

  reset() {
    this.time = this.shownAt = Number.NaN;
    this.offset.fill(0);
    this.slide.fill(0);
    this.filter.reset();
  }

  /** Seconds since the last sample, 0 to ignore the new one, or -1 to start over. */
  protected gap(time: number) {
    const dt = (time - this.time) / 1000;
    if (dt > 0.001 && dt < 0.26) {
      this.every += (dt - this.every) * 0.2;
      return dt;
    }
    return dt <= 0.001 && dt > -0.05 ? 0 : -1;
  }

  /** Lets the spring swing on to the moment that is shown now. */
  protected heal(time: number) {
    const dt = (time - this.shownAt) / 1000;
    this.shownAt = time;
    if (!(dt > 0)) return;
    const { offset, slide } = this;
    const heal = Math.min(LONGEST, this.heals * Math.max(1, this.every / USUAL));
    const e = Math.exp(-dt / heal);
    for (let d = 0; d < offset.length; d++) {
      const push = (slide[d]! + offset[d]! / heal) * dt;
      offset[d] = (offset[d]! + push) * e;
      slide[d] = (slide[d]! - push / heal) * e;
    }
  }

  protected kink(age: number, sign: 1 | -1) {
    for (let d = 0; d < this.slide.length; d++)
      this.slide[d] = this.slide[d]! + sign * drift(this.filter, d, age);
  }
}

/** A smoothed point that can be read for any moment. Times are in milliseconds and should increase. */
export class Smoothed extends Timed {
  readonly value: Float64Array;

  constructor(tuning: Tuning) {
    super(tuning);
    this.value = new Float64Array(tuning.noise.length);
  }

  push(sample: Vec, time: number, doubt = 1) {
    const { value, filter, work, offset } = this;
    const dt = this.gap(time);
    if (dt === 0) return;
    // What is on screen must stay continuous: remember the step and let `read` fade it out.
    const seen = !Number.isNaN(this.shownAt);
    const age = (this.shownAt - this.time) / 1000;
    if (dt < 0) {
      const { shownAt } = this;
      const recent = seen && time - this.time < RETURN && time > this.time;
      const shown = recent ? value.map((v, d) => v + outlook(filter, d, age) + offset[d]!) : null;
      this.reset();
      for (let d = 0; d < value.length; d++) value[d] = sample[d]!;
      this.time = time;
      if (shown) {
        this.shownAt = shownAt;
        for (let d = 0; d < value.length; d++) offset[d] = shown[d]! - value[d]!;
      }
      return;
    }
    if (seen) {
      for (let d = 0; d < value.length; d++) offset[d] = offset[d]! + value[d]! + outlook(filter, d, age);
      this.kink(age, 1);
    }
    for (let d = 0; d < value.length; d++) {
      value[d] = value[d]! + filter.advance(d, dt);
      work[d] = sample[d]! - value[d]!;
    }
    filter.correct(dt, work, doubt);
    for (let d = 0; d < value.length; d++) {
      value[d] = value[d]! + work[d]!;
      if (seen) offset[d] = offset[d]! - value[d]! - outlook(filter, d, age - dt);
    }
    if (seen) this.kink(age - dt, -1);
    this.time = time;
  }

  read(time: number, out: Vec) {
    const age = (time - this.time) / 1000;
    this.heal(time);
    for (let d = 0; d < this.value.length; d++)
      out[d] = this.value[d]! + outlook(this.filter, d, age) + this.offset[d]!;
    return out;
  }
}

/** The same for an orientation. Noise, speed and corrections are rotation vectors in the camera frame. */
export class SmoothedTurn extends Timed {
  readonly value = Float64Array.of(0, 0, 0, 1);
  private readonly turn = new Float64Array(4);
  private readonly shown = new Float64Array(4);

  private rotate(x: number, y: number, z: number, out: Vec, from: Vec) {
    qExp(this.turn, x, y, z);
    return qNormalize(qMul(out, this.turn, from));
  }

  private forecast(age: number, out: Vec) {
    const f = this.filter;
    return this.rotate(outlook(f, 0, age), outlook(f, 1, age), outlook(f, 2, age), out, this.value);
  }

  push(sample: Vec, time: number, doubt = 1) {
    const { value, filter, work, offset } = this;
    const dt = this.gap(time);
    if (dt === 0) return;
    const seen = !Number.isNaN(this.shownAt);
    const age = (this.shownAt - this.time) / 1000;
    if (seen) {
      this.forecast(age, this.shown);
      this.rotate(offset[0]!, offset[1]!, offset[2]!, this.shown, this.shown.slice());
      this.kink(age, 1);
    }
    if (dt < 0) {
      const { shownAt } = this;
      const recent = seen && time - this.time < RETURN && time > this.time;
      this.reset();
      value.set(sample as Float64Array);
      this.time = time;
      if (recent) {
        this.shownAt = shownAt;
        qDelta(offset, value, this.shown);
      }
      return;
    }
    this.rotate(filter.advance(0, dt), filter.advance(1, dt), filter.advance(2, dt), value, value.slice());
    qDelta(work, value, sample);
    filter.correct(dt, work, doubt);
    this.rotate(work[0]!, work[1]!, work[2]!, value, value.slice());
    this.time = time;
    if (seen) {
      const now = new Float64Array(4);
      this.forecast(age - dt, now);
      qDelta(offset, now, this.shown);
      this.kink(age - dt, -1);
    }
  }

  read(time: number, out: Vec) {
    this.heal(time);
    this.forecast((time - this.time) / 1000, this.shown);
    return this.rotate(this.offset[0]!, this.offset[1]!, this.offset[2]!, out, this.shown);
  }
}
