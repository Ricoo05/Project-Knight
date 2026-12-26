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
  /** Frames that never arrived since the previous one. */
  missed: number;
}

export class FrameClock {
  private last = Number.NaN;
  private period = 1000 / 30;
  private count = 0;
  private readonly recent: number[] = [];

  reset() {
    this.last = Number.NaN;
    this.count = 0;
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
    const n = Math.max(1, Math.round(gap / this.period));
    const expected = this.last + n * this.period;
    const error = stamp - expected;
    // Lock quickly at first, then hold the beat firmly.
    const phase = Math.max(0.12, 0.9 / (1 + this.count * 0.35));
    const settle = Math.max(0.012, 0.2 / (1 + this.count * 0.35));
    this.period = Math.min(120, Math.max(7, this.period + (error * settle) / n));
    this.last = expected + error * phase;
    return { time: this.last, period: this.period, missed: n - 1 };
  }
}
