import { describe, expect, it } from 'vitest';
import { knight, PATHS, run } from '../bench/tracking.ts';
import { FrameClock } from '../src/core/clock.ts';
import { SmoothedTurn } from '../src/core/filter.ts';
import { HandEstimate } from '../src/core/hand-estimate.ts';
import { ANGLES } from '../src/core/hand-model.ts';
import { qDelta, qExp } from '../src/core/math.ts';
import { random } from './synthetic.ts';

describe('camera clock', () => {
  it('recovers an even beat from uneven arrival', () => {
    const r = random(4);
    const clock = new FrameClock();
    const steps: number[] = [];
    let last = 0;
    for (let i = 0; i < 300; i++) {
      const { time } = clock.tick(1000 + i * 33.37 + (r.next() < 0.15 ? 14 * r.next() : 3 * r.next()));
      if (i > 60) steps.push(time - last);
      last = time;
    }
    const spread = Math.max(...steps) - Math.min(...steps);
    expect(spread).toBeLessThan(4.5);
  });

  it('does not take a late picture for a lost one', () => {
    const r = random(9);
    const clock = new FrameClock();
    let missed = 0;
    let off = 0;
    for (let i = 0; i < 900; i++) {
      const late = r.next() < 0.08 ? 14 + 10 * r.next() : 2 * r.next();
      const beat = clock.tick(i * 33.333 + late);
      if (i <= 60) continue;
      missed += beat.missed;
      off = Math.max(off, Math.abs(beat.time - i * 33.333));
    }
    expect(missed).toBe(0);
    expect(off).toBeLessThan(6);
  });

  it('keeps time through dropped frames', () => {
    const clock = new FrameClock();
    let beat = clock.tick(0);
    for (let i = 1; i < 60; i++) beat = clock.tick(i * 33.3);
    beat = clock.tick(62 * 33.3);
    expect(beat.missed).toBe(2);
    expect(beat.time).toBeCloseTo(62 * 33.3, 0);
  });

  it('follows a camera that halves its rate in the dark', () => {
    const clock = new FrameClock();
    let t = 0;
    for (let i = 0; i < 40; i++) clock.tick((t += 33.3));
    let beat = clock.tick((t += 66.6));
    for (let i = 0; i < 30; i++) beat = clock.tick((t += 66.6));
    expect(beat.period).toBeGreaterThan(60);
    expect(beat.time).toBeCloseTo(t, -1);
  });
});

describe('pointer on synthetic hand movement', () => {
  const measure = (name: string) => run(PATHS[name]!, () => knight(), 21);

  it('is steady when the hand is still', () => {
    const r = measure('still');
    expect(r.judder).toBeLessThan(0.8);
    expect(r.error).toBeLessThan(3.5);
  });

  it('follows reaching movement at less than half the error of version 1 (36.8 px)', () => {
    const r = measure('reach');
    expect(r.error).toBeLessThan(18.4);
    expect(r.judder).toBeLessThan(13);
  });

  it('keeps up with waving', () => {
    expect(measure('wave').error).toBeLessThan(43);
  });
});

describe('orientation', () => {
  it('predicts a steady turn between samples', () => {
    const turn = new SmoothedTurn({ noise: [0.02, 0.02, 0.01], calm: 0.1, agile: 300 });
    const speed = 2;
    const at = (ms: number) => qExp(new Float64Array(4), 0, (speed * ms) / 1000, 0);
    for (let t = 0; t <= 600; t += 33) turn.push(at(t), t);
    const seen = new Float64Array(4);
    turn.read(594 + 20, seen);
    turn.read(594 + 25, seen);
    const off = qDelta(new Float64Array(3), at(594 + 25), seen);
    expect(Math.hypot(...off)).toBeLessThan(0.02);
  });
});

describe('the armour on a moving hand', () => {
  /** Shows a hand 60 times a second. A camera sees it 30 times, and each picture is known 40 ms later. */
  const show = (x: (ms: number) => number, bend: (ms: number, picture: number) => number) => {
    const r = random(6);
    const estimate = new HandEstimate();
    const shown: { t: number; x: number; bend: number }[] = [];
    let picture = 0;
    for (let t = 0; t < 8000; t += 1000 / 60) {
      for (; (picture * 1000) / 30 + 40 <= t; picture++) {
        const at = (picture * 1000) / 30;
        const position = Float64Array.of(x(at) + r.gauss() * 0.0004, 0, -0.6);
        const angles = new Float64Array(ANGLES).fill(bend(at, picture) + r.gauss() * 0.02);
        estimate.push({ position, rotation: Float64Array.of(0, 0, 0, 1), angles, error: 0 }, at);
      }
      if (t < 500) continue;
      const pose = estimate.read(t);
      shown.push({ t, x: pose.position[0]!, bend: pose.angles[6]! });
    }
    return shown;
  };
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]!;

  it('does not trail a hand that crosses the picture', () => {
    const speed = 0.0003;
    // Back and forth, so that it stays in the picture. Only the even stretches count.
    const x = (ms: number) => speed * (Math.abs((ms % 2000) - 1000) - 500);
    const late = show(x, () => 0.4)
      .filter(({ t }) => t % 1000 > 300 && t % 1000 < 950)
      .map((s) => ((s.x - x(s.t)) / speed) * (s.t % 2000 < 1000 ? 1 : -1));
    expect(Math.abs(middle(late))).toBeLessThan(16);
  });

  it('stays still when the hand does', () => {
    const shown = show(
      () => 0,
      () => 0.4,
    );
    expect(Math.max(...shown.map((s) => Math.abs(s.x)))).toBeLessThan(0.002);
  });

  it('is not thrown off by one wrong picture of a finger', () => {
    const shown = show(
      () => 0,
      (_, picture) => (picture % 45 === 44 ? 1.2 : 0.4),
    );
    expect(Math.max(...shown.map((s) => Math.abs(s.bend - 0.4)))).toBeLessThan(0.5);
  });
});
