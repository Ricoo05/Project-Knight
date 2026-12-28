import { Matrix4, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { BODY_SEGMENTS, BodyRig } from '../src/render/body-rig.ts';
import { BodySuit } from '../src/render/suit.ts';
import { joints, observe, type Person, person, picture, poses } from './synthetic-body.ts';

const LENS = { tan: 0.65, aspect: 16 / 9 };
const NOBODY = [null, null] as const;
const SHOW = 1000 / 60;

/** Lets the networks see a person as often as the real ones do, and draws 60 pictures a second. */
function watch(
  who: (t: number) => Person,
  ms: number,
  noise?: () => number,
  each?: (rig: BodyRig, t: number) => void,
) {
  const rig = new BodyRig();
  let face = 0;
  let body = 0;
  for (let t = 0; t < ms; t += SHOW) {
    // Results arrive late: the picture on the screen is newer than they are.
    if (t - face >= 33) {
      rig.seeFace(observe(who(face), face, LENS, noise).face, LENS);
      face += 33;
    }
    if (t - body >= 66) {
      rig.seeBody(observe(who(body), body, LENS, noise).body, LENS);
      body += 50;
    }
    rig.update(t - 33, SHOW, NOBODY);
    each?.(rig, t - 33);
  }
  return rig;
}
const still = (pose: Partial<Person>) => () => ({ ...person(), ...pose });
const spot = (rig: BodyRig, i: number) =>
  new Vector3().setFromMatrixPosition(new Matrix4().fromArray(rig.segments, i * 16));
/** Pixels of a 1280 wide picture between two points. */
const apart = (a: Vector3, b: Vector3) => {
  const [p, q] = [picture(a, LENS), picture(b, LENS)];
  return Math.hypot((p[0] - q[0]) * 1280, (p[1] - q[1]) * 720);
};
const HELMET = 0;
const CHEST = 3;
const ARMS = 8;

describe('the suit on a body', () => {
  test('a hand on the body lies on the armour, not in it', () => {
    const rig = watch(still({}), 1500);
    const hand = (at: Vector3) => Array.from({ length: 21 }, () => at.toArray()).flat();
    for (const part of [HELMET, CHEST]) {
      const inside = spot(rig, part);
      inside.y -= 0.05;
      const k = rig.room(hand(inside));
      expect(k).toBeLessThan(0.95);
      expect(k).toBeGreaterThan(0.6);
      // Once it is there, it stays there.
      expect(rig.room(hand(inside.clone().multiplyScalar(k)))).toBeGreaterThan(0.99);
    }
    expect(rig.room(hand(new Vector3(0, -0.1, -0.35)))).toBe(1);
    expect(rig.room(hand(new Vector3(0.6, 0.2, -1)))).toBe(1);
  });

  for (const [name, pose] of Object.entries(poses)) {
    test(`covers a person: ${name}`, () => {
      const rig = watch(still(pose), 1500);
      const real = joints({ ...person(), ...pose });
      expect(rig.present).toBe(true);
      expect(apart(spot(rig, HELMET), real.head!)).toBeLessThan(6);
      expect(spot(rig, HELMET).distanceTo(real.head!)).toBeLessThan(0.05);
      const middle = real.shoulder0!.clone().add(real.shoulder1!).multiplyScalar(0.5);
      expect(apart(spot(rig, CHEST), middle)).toBeLessThan(12);
      for (const k of [0, 1]) {
        const [x, y] = picture(real[`elbow${k}`]!, LENS);
        if (x < 0 || x > 1 || y < 0 || y > 1) continue;
        expect(apart(rig.joints[`elbow${k}`]!, real[`elbow${k}`]!), `elbow ${k}`).toBeLessThan(14);
        expect(rig.joints[`elbow${k}`]!.distanceTo(real[`elbow${k}`]!), `elbow ${k}`).toBeLessThan(0.14);
      }
      expect(rig.segments.every(Number.isFinite)).toBe(true);
      expect(rig.segments.length).toBe(BODY_SEGMENTS * 16);
    });
  }

  test('stays upright when arms in front of the shoulders confuse the network', () => {
    const rig = new BodyRig();
    for (let t = 0; t < 1500; t += SHOW) {
      const { face, body } = observe(person(), t, LENS);
      // One shoulder above the other, as really happened with both arms in front of the face.
      const p = body.points!;
      p.set([0.62, 0.35], 12 * 4);
      p.set([0.64, 0.9], 11 * 4);
      rig.seeFace(face, LENS);
      rig.seeBody(body, LENS);
      rig.update(t, SHOW, NOBODY);
    }
    const up = new Vector3().setFromMatrixColumn(new Matrix4().fromArray(rig.segments, CHEST * 16), 1);
    expect(up.normalize().y).toBeGreaterThan(0.85);
    expect(spot(rig, CHEST).distanceTo(new Vector3(0, -0.22, -0.85))).toBeLessThan(0.12);
    expect(rig.scale).toBeGreaterThan(0.8);
  });

  test('knows how large somebody is', () => {
    expect(watch(still({ size: 0.9 }), 4000).scale).toBeGreaterThan(0.85);
  });

  test('stands still on a person who stands still', () => {
    let seed = 5;
    const dice = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * 0.004;
    };
    let before: Vector3 | null = null;
    let worst = 0;
    watch(still({}), 4000, dice, (rig, t) => {
      const at = spot(rig, CHEST);
      if (before && t > 1500) worst = Math.max(worst, apart(at, before));
      before = at;
    });
    expect(worst).toBeLessThan(1.2);
  });

  test('follows a person who sways, without lag or jumps', () => {
    const sway = (t: number): Person => ({ ...person(), at: [0.16 * Math.sin(t / 420), -0.22, -0.85] });
    let late = 0;
    let jerk = 0;
    let one: Vector3 | null = null;
    let two: Vector3 | null = null;
    watch(sway, 5000, undefined, (rig, t) => {
      const at = spot(rig, HELMET);
      if (t > 1200) {
        late = Math.max(late, apart(at, joints(sway(t)).head!));
        if (one && two) jerk = Math.max(jerk, Math.abs(at.x - 2 * one.x + two.x));
      }
      two = one;
      one = at;
    });
    expect(late).toBeLessThan(14);
    expect(jerk).toBeLessThan(0.0012);
  });

  test('folds away when nobody is there, and never shows legs that are not seen', () => {
    const rig = watch(still({}), 1000);
    const leg = 14 * 16;
    expect(rig.segments.slice(leg, leg + 16).every((v) => v === 0)).toBe(true);
    for (let t = 1000; t < 3000; t += SHOW) rig.update(t, SHOW, NOBODY);
    expect(rig.anybody).toBe(false);
    expect(rig.segments.every((v) => v === 0)).toBe(true);
  });

  test('finds the elbow of a raised hand when it is below the picture, and does not jump there', () => {
    const rig = watch(still({}), 900);
    let before = rig.joints.elbow0!.clone();
    let step = 0;
    for (let t = 900; t < 1700; t += SHOW) {
      if (t < 1650) rig.seeBody(observe(person(), t, LENS).body, LENS);
      rig.update(t, SHOW, [[0.22, -0.12, -0.55], null]);
      step = Math.max(step, rig.joints.elbow0!.distanceTo(before));
      before = rig.joints.elbow0!.clone();
    }
    const { shoulder0: s, elbow0: e, wrist0: w } = rig.joints;
    expect(step).toBeLessThan(0.05);
    expect(s!.distanceTo(e!)).toBeCloseTo(0.285 * rig.scale, 2);
    expect(e!.distanceTo(w!)).toBeCloseTo(0.25 * rig.scale, 1);
    expect(e!.y).toBeLessThan(s!.y);
  });

  test('the sleeve ends at the hand that is tracked', () => {
    const rig = watch(still({}), 600);
    rig.update(600, SHOW, [[0.2, -0.1, -0.5], null]);
    for (let t = 616; t < 1300; t += SHOW) rig.update(t, SHOW, [[0.2, -0.1, -0.5], null]);
    expect(rig.joints.wrist0!.distanceTo(new Vector3(0.2, -0.1, -0.5))).toBeLessThan(0.002);
    const m = new Matrix4().fromArray(rig.segments, ARMS * 16);
    expect(Number.isFinite(m.determinant())).toBe(true);
  });
});

describe('putting the suit on', () => {
  const run = (suit: BodySuit, worn: boolean, present: boolean, ms: number) => {
    const events: string[] = [];
    for (let t = 0; t < ms; t += SHOW) suit.update(worn, present, SHOW, (e) => events.push(e));
    return events;
  };

  test('waits for somebody, closes, and lights the visor last', () => {
    const suit = new BodySuit();
    suit.again();
    expect(run(suit, true, false, 3000)).toEqual([]);
    expect(run(suit, true, true, 4000)).toEqual(['dress']);
    expect(suit.power).toBe(1);
    expect(suit.eyes).toBe(0);
    expect(run(suit, true, true, 2000)).toEqual(['seal']);
    expect(suit.eyes).toBe(1);
  });

  test('comes off, and starts again from the beginning', () => {
    const suit = new BodySuit();
    run(suit, true, true, 6000);
    suit.again();
    expect(run(suit, true, true, 6000)).toEqual(['dress', 'seal']);
    expect(run(suit, false, true, 3000)).toEqual(['undress']);
    expect(suit.assembly).toBe(0);
  });
});
