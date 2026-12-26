import { describe, expect, it } from 'vitest';
import { features, nameSign } from '../src/core/gestures.ts';
import { defaultShape } from '../src/core/hand-model.ts';
import { HandSolver } from '../src/core/hand-solver.ts';
import { matFromQ } from '../src/core/math.ts';
import photos from './landmarks.json' with { type: 'json' };
import { joints, observe, random, randomPose } from './synthetic.ts';

const DEG = 180 / Math.PI;

function recover(pixel: number, depth: number, frames: number) {
  const r = random(11);
  const off: number[] = [];
  const bend: number[] = [];
  for (let n = 0; n < 120; n++) {
    const truth = randomPose(r);
    const solver = new HandSolver();
    let pose = solver.solve(observe(truth, r, pixel, depth), null);
    for (let i = 1; i < frames; i++) pose = solver.solve(observe(truth, r, pixel, depth), pose);
    const a = joints(truth).joints;
    const fit = { ...truth, position: [...pose.position], angles: [...pose.angles] };
    const q = pose.rotation;
    const half = Math.acos(Math.min(1, Math.abs(q[3]!)));
    const s = Math.sin(half) || 1;
    const sign = Math.sign(q[3]!) || 1;
    fit.turn = [q[0]!, q[1]!, q[2]!].map((v) => ((v * sign) / s) * 2 * half);
    const b = joints(fit, solver.shape).joints;
    let sum = 0;
    // Distance between the true and the fitted joints after removing the depth shift both share.
    const k = truth.position[2]! / pose.position[2]!;
    for (let i = 0; i < 63; i++) sum += (a[i]! - b[i]! * k) ** 2;
    off.push(Math.sqrt(sum / 21) * 1000);
    bend.push(
      ...[6, 7, 10, 11, 14, 15, 18, 19].map((i) => Math.abs(pose.angles[i]! - truth.angles[i]!) * DEG),
    );
  }
  const median = (v: number[]) => v.toSorted((x, y) => x - y)[v.length >> 1]!;
  return { joints: median(off), bend: median(bend) };
}

describe('hand solver', () => {
  it('finds the exact pose of a perfectly observed hand', () => {
    const e = recover(0, 0, 4);
    expect(e.joints).toBeLessThan(1.5);
    expect(e.bend).toBeLessThan(3);
  });

  it('stays close with the noise of a real webcam', () => {
    const e = recover(0.0012, 0.006, 6);
    expect(e.joints).toBeLessThan(6);
    expect(e.bend).toBeLessThan(8);
  });

  it('keeps every bone at its learned length and every joint within human limits', () => {
    const r = random(5);
    const solver = new HandSolver();
    const pose = solver.solve(observe(randomPose(r), r, 0.002, 0.01), null);
    expect(pose.angles.every((a) => a > -0.75 && a < 2.2)).toBe(true);
    const home = defaultShape().bones;
    solver.shape.bones.forEach((b, i) => {
      expect(b / home[i]!).toBeGreaterThan(0.77);
      expect(b / home[i]!).toBeLessThan(1.29);
    });
  });

  it('learns the proportions of a larger finger', () => {
    const r = random(9);
    const shape = defaultShape();
    shape.bones[3] = shape.bones[3]! * 1.15;
    const solver = new HandSolver();
    for (let i = 0; i < 400; i++) solver.solve(observe(randomPose(r), r, 0.0008, 0.003, shape), null);
    expect(solver.shape.bones[3]! / defaultShape().bones[3]!).toBeGreaterThan(1.09);
  });

  it('is fast enough to be free', () => {
    const r = random(2);
    const o = Array.from({ length: 50 }, () => observe(randomPose(r), r, 0.001, 0.005));
    const solver = new HandSolver();
    // The best of ten rounds, so that other work on the computer does not count.
    let best = Number.POSITIVE_INFINITY;
    for (let round = 0; round < 10; round++) {
      const start = performance.now();
      for (const x of o) solver.solve(x, null);
      best = Math.min(best, (performance.now() - start) / o.length);
    }
    expect(best).toBeLessThan(2);
  });
});

describe('real photographs', () => {
  const read = (name: keyof typeof photos) => {
    const p = photos[name];
    const image = p.image.flat();
    const world = p.world.flatMap(([x, y, z]) => [x!, -y!, -z!]);
    const rays = p.image.flatMap(([x, y]) => [(x! - 0.5) * 1.3, ((0.5 - y!) * 1.3) / p.aspect]);
    return { image, world, rays, aspect: p.aspect, sign: p.gesture, sure: p.gscore };
  };

  it.each([
    ['victory', 'V sign'],
    ['fist', 'Fist'],
    ['pointing_up', 'Point'],
    ['thumb_up', 'Thumb up'],
  ] as const)('%s reads as %s', (name, expected) => {
    const p = read(name);
    expect(nameSign(features(p.world, p.image, p.aspect), p.sign, p.sure)).toBe(expected);
  });

  it('fits a V sign: palm to the camera, two fingers straight, two folded', () => {
    const p = read('victory');
    const solver = new HandSolver();
    let pose = solver.solve({ rays: p.rays, world: p.world, chirality: 1 }, null);
    for (let i = 0; i < 20; i++) pose = solver.solve({ rays: p.rays, world: p.world, chirality: 1 }, pose);
    expect(pose.error).toBeLessThan(5);
    expect(matFromQ(new Float64Array(9), pose.rotation)[8]).toBeLessThan(-0.8);
    const bent = (finger: number) =>
      (pose.angles[5 + finger * 4 + 1]! + pose.angles[5 + finger * 4 + 2]!) * DEG;
    expect(bent(0)).toBeLessThan(60);
    expect(bent(1)).toBeLessThan(60);
    expect(bent(2)).toBeGreaterThan(110);
    expect(bent(3)).toBeGreaterThan(110);
  });
});
