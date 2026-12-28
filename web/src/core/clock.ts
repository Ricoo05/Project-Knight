// Recovers the camera's even beat.
//
// A webcam sensor exposes frames at a steady rate, but USB, decoding and scheduling deliver them unevenly.
// Dividing movement by those uneven gaps makes the measured speed, and everything predicted from it, lurch.
// This is a small phase-locked loop: it follows the average beat and ignores the jitter around it.

export interface Beat {
  /** Best estimate of when the frame was captured, on the clock of the input, in milliseconds. */
  time: number;
  /** Current length of one camera frame in milliseconds. */
  period: number;
  /** Frames that never arrived since the previous one. -1 takes one back that was only late. */
  missed: number;
}

/**
 * A busy computer stamps a picture up to most of a beat late. Only a gap close to two whole beats is a lost picture:
 * counting a late one as lost puts the clock a beat ahead, and every hand is then predicted from the wrong moment.
 */
const LOST = 0.2;
/** Pictures are late, never early, so an early one says more about the beat. */
const EARLY = 2.2;
const LATE = 0.5;

export class FrameClock {
  private last = Number.NaN;
  private period = 1000 / 30;
  private count = 0;
  /** Whether the last picture was taken for one that came after a lost one. */
  private jumped = false;
  private readonly recent: number[] = [];

  reset() {
    this.last = Number.NaN;
    this.count = 0;
    this.jumped = false;
    this.recent.length = 0;
  }

  tick(stamp: number): Beat {
    const gap = stamp - this.last;
    if (!(gap > 0 && gap < 400)) {
      this.last = stamp;
      this.count = 0;
      return { time: stamp, period: this.period, missed: 0 };
    }
    this.recent.push(gap);
    if (this.recent.length > 15) this.recent.shift();
    this.count++;
    // Cameras drop to half rate in the dark. The median notices within half a second.
    if (this.count % 5 === 0) {
      const typical = this.recent.toSorted((a, b) => a - b)[this.recent.length >> 1]!;
      if (Math.abs(typical - this.period) > this.period * 0.22) this.period = typical;
    }
    const n = Math.max(1, Math.floor(gap / this.period + LOST));
    if (this.jumped && gap < this.period * 0.45) {
      // Two pictures at once: the one before was only very late, and none was lost.
      this.jumped = false;
      this.last += this.period * 0.2;
      return { time: this.last, period: this.period, missed: -1 };
    }
    this.jumped = n > 1;
    const expected = this.last + n * this.period;
    const error = stamp - expected;
    // Lock quickly at first, then hold the beat firmly.
    const trust = error < 0 ? EARLY : LATE;
    const phase = Math.min(0.9, Math.max(0.12 * trust, 0.9 / (1 + this.count * 0.35)));
    const settle = Math.max(0.012 * trust, 0.2 / (1 + this.count * 0.35));
    this.period = Math.min(120, Math.max(7, this.period + (error * settle) / n));
    this.last = expected + error * phase;
    return { time: this.last, period: this.period, missed: n - 1 };
  }
}
