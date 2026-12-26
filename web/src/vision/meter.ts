/** Recent durations of one step, for the vision panel and the performance report. */
export class Meter {
  private readonly values: Float32Array;
  private readonly times: Float64Array;
  private next = 0;
  private count = 0;

  /** The first runs of a network prepare it and say nothing about its speed. */
  private warm: number;

  constructor(size = 90, warm = 0) {
    this.warm = warm;
    this.values = new Float32Array(size);
    this.times = new Float64Array(size);
  }

  push(value: number, time: number) {
    if (this.warm-- > 0) return;
    this.values[this.next] = value;
    this.times[this.next] = time;
    this.next = (this.next + 1) % this.values.length;
    this.count = Math.min(this.count + 1, this.values.length);
  }

  /** Oldest to newest. */
  history(): number[] {
    return Array.from(
      { length: this.count },
      (_, i) => this.values[(this.next - this.count + i + this.values.length) % this.values.length]!,
    );
  }

  quantile(q: number) {
    if (!this.count) return 0;
    const sorted = this.history().sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  }

  /** Runs per second over the recorded span, or 0 when nothing arrived for a while. */
  rate(time: number) {
    if (this.count < 2) return 0;
    const size = this.values.length;
    const newest = this.times[(this.next - 1 + size) % size]!;
    const oldest = this.times[(this.next - this.count + size) % size]!;
    if (time - newest > 2500) return 0;
    return ((this.count - 1) * 1000) / Math.max(1, newest - oldest);
  }
}
