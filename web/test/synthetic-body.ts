// A simulated person in front of the camera, and what the networks would say about them.
import { Euler, Quaternion, Vector3 } from 'three';
import { RAD } from '../src/core/math.ts';
import { FACE, type Lens, turned } from '../src/render/body-rig.ts';
import type { BodySeen, FaceSeen } from '../src/workers/messages.ts';

/** Angles in degrees, distances in metres. The first of two values is the right side of the mirrored picture. */
export interface Person {
  /** Middle between the shoulders. */
  at: [number, number, number];
  /** Turn, bend and tilt of the chest. */
  trunk: [number, number, number];
  head: [yaw: number, pitch: number, roll: number];
  /** Upper arm: up to the side, then to the front. Elbow: how far it bends, and around the upper arm. */
  arms: [number, number, number, number][];
  size: number;
  /** Standing far enough away to be seen down to the feet. */
  legs: boolean;
}

export const person = (): Person => ({
  at: [0, -0.22, -0.85],
  trunk: [0, 0, 0],
  head: [0, 0, 0],
  arms: [
    [14, 12, 25, 0],
    [14, 12, 25, 0],
  ],
  size: 1,
  legs: false,
});

export const poses: Record<string, Partial<Person>> = {
  front: {},
  turned: { trunk: [28, 0, 0], head: [16, 4, 0] },
  up: {
    arms: [
      [104, 0, 80, 0],
      [96, 10, 85, 0],
    ],
  },
  lean: { trunk: [-8, 6, 10], head: [-20, -8, 12] },
  near: { at: [0.05, -0.2, -0.6] },
  whole: {
    at: [0, 0.4, -2.9],
    legs: true,
    arms: [
      [24, 6, 14, 0],
      [20, 8, 18, 0],
    ],
  },
};

const deg = (v: number) => v * RAD;

/** True positions of the joints in metres. */
export function joints(p: Person): Record<string, Vector3> {
  const s = p.size;
  const turn = new Quaternion().setFromEuler(
    new Euler(deg(p.trunk[1]), deg(p.trunk[0]), deg(p.trunk[2]), 'YXZ'),
  );
  const at = new Vector3(...p.at);
  const place = (x: number, y: number, z: number) =>
    new Vector3(x, y, z).multiplyScalar(s).applyQuaternion(turn).add(at);
  const out: Record<string, Vector3> = { head: place(0, 0.232, 0.035) };
  [1, -1].forEach((k, i) => {
    const [side, front, bend, around] = p.arms[i]!;
    out[`shoulder${i}`] = place(k * 0.1775, 0, 0);
    const upper = new Quaternion()
      .setFromEuler(new Euler(-deg(front), 0, k * deg(side), 'ZXY'))
      .premultiply(turn);
    const down = new Vector3(0, -0.285 * s, 0).applyQuaternion(upper);
    out[`elbow${i}`] = out[`shoulder${i}`]!.clone().add(down);
    const elbow = new Quaternion().setFromEuler(new Euler(-deg(bend), k * deg(around), 0, 'YXZ'));
    const fore = upper.clone().multiply(elbow);
    out[`wrist${i}`] = out[`elbow${i}`]!.clone().add(new Vector3(0, -0.25 * s, 0).applyQuaternion(fore));
    out[`hip${i}`] = place(k * 0.098, -0.495, 0);
    out[`knee${i}`] = place(k * 0.11, -0.92, 0.01);
    out[`ankle${i}`] = place(k * 0.12, -1.335, 0);
    out[`toe${i}`] = place(k * 0.13, -1.38, 0.14);
    out[`ear${i}`] = new Vector3(k * 0.076 * s, 0.005, -0.02)
      .applyQuaternion(turned(...p.head))
      .add(out.head!);
  });
  out.nose = new Vector3(0, -0.011 * s, 0.075 * s).applyQuaternion(turned(...p.head)).add(out.head!);
  return out;
}

const INDEX: Record<string, number> = {
  nose: 0,
  ear0: 8,
  ear1: 7,
  shoulder0: 12,
  shoulder1: 11,
  elbow0: 14,
  elbow1: 13,
  wrist0: 16,
  wrist1: 15,
  hip0: 24,
  hip1: 23,
  knee0: 26,
  knee1: 25,
  ankle0: 28,
  ankle1: 27,
  toe0: 32,
  toe1: 31,
};

/** Where the mirrored camera picture shows a point. */
export const picture = (v: Vector3, { tan, aspect }: Lens): [number, number] => [
  0.5 + v.x / -v.z / (2 * tan),
  0.5 - (v.y / -v.z / (2 * tan)) * aspect,
];

export function observe(p: Person, time: number, lens: Lens, noise: () => number = () => 0) {
  const all = joints(p);
  const hips = -(all.hip0!.z + all.hip1!.z) / 2;
  const points = new Float32Array(33 * 4);
  for (const [name, i] of Object.entries(INDEX)) {
    const v = all[name]!;
    const [x, y] = picture(v, lens);
    const inside = x > -0.02 && x < 1.02 && y > -0.02 && y < 1.02;
    const depth = (-v.z - hips) / (0.6 * 2 * lens.tan * hips);
    points.set([x + noise(), y + noise(), depth + noise() * 4, inside ? 0.99 : 0.05], i * 4);
  }
  const face = new Float32Array(478 * 3);
  const turn = turned(...p.head);
  for (const [i, x, y, z] of FACE) {
    const v = new Vector3(x, y, z).multiplyScalar(p.size).applyQuaternion(turn).add(all.head!);
    const [u, w] = picture(v, lens);
    face.set([u + noise() * 0.4, w + noise() * 0.4, 0], i * 3);
  }
  const head = { x: 0, y: 0, z: 0, yaw: p.head[0], pitch: p.head[1], roll: p.head[2] };
  return {
    body: { type: 'body', time, ms: 0, points } satisfies BodySeen as BodySeen,
    face: { type: 'face', time, ms: 0, points: face, head } satisfies FaceSeen as FaceSeen,
  };
}
