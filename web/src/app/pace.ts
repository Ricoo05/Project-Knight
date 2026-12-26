// Watches the picture's rhythm. Counts late frames, and lowers the 3D resolution when the computer cannot keep up.

const STEPS = [1, 0.85, 0.72, 0.6, 0.5];

export class Pace {
  /** Milliseconds between two pictures on this display. */
  period = 16.67;
  frames = 0;
  late = 0;
  /** Index into STEPS. */
  step = 0;
  private last = 0;
  private readonly gaps: number[] = [];
  private window: { late: boolean; time: number }[] = [];
  private since = 0;
  private patience = 6000;

  /** Call once per picture. Returns a new resolution when it should change, or null. */
  tick(time: number, steady: boolean): number | null {
    const gap = time - this.last;
    this.last = time;
    if (gap <= 0 || gap > 250) return null;
    this.gaps.push(gap);
    if (this.gaps.length > 120) this.gaps.shift();
    if (this.frames % 30 === 0 && this.gaps.length > 20) {
      const sorted = [...this.gaps].sort((a, b) => a - b);
      this.period = Math.max(3.5, sorted[Math.floor(sorted.length * 0.3)]!);
    }
    this.frames++;
    const late = gap > this.period * 1.6;
    if (late) this.late++;
    if (!steady) {
      this.window = [];
      this.since = time;
      return null;
    }
    this.window.push({ late, time });
    while (this.window.length && time - this.window[0]!.time > 2000) this.window.shift();
    const share = this.window.filter((w) => w.late).length / Math.max(1, this.window.length);
    const held = time - this.since;
    if (share > 0.12 && this.window.length > 40 && held > 1500 && this.step < STEPS.length - 1) {
      this.step++;
      this.since = time;
      this.window = [];
      this.patience = Math.min(60000, this.patience * 1.8);
      return STEPS[this.step]!;
    }
    if (share < 0.01 && held > this.patience && this.step > 0) {
      this.step--;
      this.since = time;
      this.window = [];
      return STEPS[this.step]!;
    }
    return null;
  }

  get rate() {
    if (this.gaps.length < 5) return 0;
    const recent = this.gaps.slice(-60);
    return 1000 / (recent.reduce((a, b) => a + b, 0) / recent.length);
  }

  get history() {
    return this.gaps;
  }
}
