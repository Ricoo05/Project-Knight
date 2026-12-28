// Places the rigid parts of the suit on a tracked body: helmet, chest, arms and legs.
//
// One camera knows the direction to every joint, but not its distance. The face gives the distance of the head, the
// known length of each bone says how far it leans towards the camera, and everything else follows from the picture,
// so the armour always covers what the camera shows.

import { Matrix4, Quaternion, Vector3 } from 'three';
import { Smoothed, SmoothedTurn } from '../core/filter.ts';
import { clamp, qExp, qMul, RAD, smoothstep } from '../core/math.ts';
import type { BodySeen, FaceSeen } from '../workers/messages.ts';

const ONES = ['helmet', 'face', 'neck', 'chest', 'abdomen', 'pelvis'] as const;
const PAIRS = ['pauldron', 'arm', 'elbow', 'sleeve', 'thigh', 'knee', 'shin', 'foot'] as const;
type One = (typeof ONES)[number];
type Pair = (typeof PAIRS)[number];
/** The order used in the model file. Of each pair, the one on the right of the mirrored picture comes first. */
export const BODY_SEGMENTS = ONES.length + PAIRS.length * 2;
const one = (name: One) => ONES.indexOf(name);
const pair = (name: Pair, k: number) => ONES.length + PAIRS.indexOf(name) * 2 + k;

/** Points of the face whose place in the head is known, in metres, mirrored. */
export const FACE = [
  [1, 0, -0.01127, 0.07476],
  [10, 0, 0.08262, 0.04482],
  [152, 0, -0.09403, 0.04264],
  [33, 0.04446, 0.02664, 0.03173],
  [263, -0.04446, 0.02664, 0.03173],
  [234, 0.07664, 0.00673, -0.02436],
  [454, -0.07664, 0.00673, -0.02436],
] as const;

/** Joints of the body network, for the right and the left of the mirrored picture. */
const JOINTS = {
  ear: [8, 7],
  shoulder: [12, 11],
  elbow: [14, 13],
  wrist: [16, 15],
  hip: [24, 23],
  knee: [26, 25],
  ankle: [28, 27],
  toe: [32, 31],
} as const;
type Joint = keyof typeof JOINTS;
const NOSE = 0;
const USED = [NOSE, ...Object.values(JOINTS).flat()];

/** Metres between the shoulder joints the network marks, on a person the model fits. */
const SHOULDERS = 0.355;
/** The same distance in the model. */
const MODEL_SHOULDERS = 0.372;
const UPPER = 0.285;
const FORE = 0.25;
const THIGH = 0.425;
const SHIN = 0.415;
/** From the chest down to the hip joints. */
const TRUNK = 0.495;
/** The helmet is a little larger than the head inside it. */
const HELMET = 1.06;
/** The shoulders are this far behind the middle of the head. */
const BEHIND = 0.035;
/** From the shoulders up to the middle of the head. */
const NECK = 0.225;
/** How far shoulders can tilt and turn in front of a camera, in radians. */
const TILT = 26 * RAD;
const TURN = 62 * RAD;
/** How far the shoulder plate may turn, in radians, and how much longer than a real arm bone may look. */
const PLATE = 38 * RAD;
const TEAR = 1.35;
const WARY = 500;
/** Milliseconds after which something that is not seen any more is not known any more. */
const FORGET = 900;
const UP = new Vector3(0, 1, 0);

/** The parts a hand can touch, as round bodies: part, middle and half its size, in metres. */
const ROUND = [
  [one('helmet'), 0, 0.03, -0.03, 0.1, 0.145, 0.15],
  [one('neck'), 0, -0.01, 0, 0.08, 0.075, 0.08],
  [one('chest'), 0, -0.055, -0.01, 0.23, 0.2, 0.135],
  [one('abdomen'), 0, -0.095, -0.015, 0.19, 0.17, 0.115],
  [one('pelvis'), 0, -0.08, -0.015, 0.2, 0.13, 0.12],
  [pair('pauldron', 0), 0.027, 0.015, 0, 0.07, 0.085, 0.1],
  [pair('pauldron', 1), -0.027, 0.015, 0, 0.07, 0.085, 0.1],
] as const;

/** Joints of a hand that stay in front of the suit, the room they need in metres, and how close they may come. */
const TOUCH = [0, 4, 5, 8, 9, 12, 16, 17, 20];
const ROOM = 0.025;
const NEAREST = 0.55;

export interface Lens {
  /** Tangent of half the horizontal field of view, and width by height of the picture. */
  tan: number;
  aspect: number;
}

/** Wrist of a tracked hand in metres. */
export type Wrists = readonly [ArrayLike<number> | null, ArrayLike<number> | null];

class Limb {
  readonly track = new Smoothed({ noise: [0.004, 0.004, 0.035], calm: 0.35, agile: 24, patient: true });
  /** How well it was seen lately, 0 to 1. */
  seen = 0;
  readonly now = new Float64Array(3);
}

export class BodyRig {
  /** Column-major 4x4 matrices in the model's order. A part that is not there is folded into nothing. */
  readonly segments = new Float32Array(BODY_SEGMENTS * 16);
  /** Middle of the chest, for the lamps. */
  readonly chest = new Vector3(0, -0.2, -0.8);
  /** Size of this body relative to the model. */
  scale = 1;
  /** Whether the shoulders are seen, and whether anything of somebody is. */
  present = false;
  anybody = false;
  /** Joints as placed, by name and side. For tests. */
  readonly joints: Record<string, Vector3> = {};

  private readonly limbs = new Map(USED.map((j) => [j, new Limb()]));
  private readonly head = new Smoothed({ noise: [0.0012, 0.0012, 0.008], calm: 0.25, agile: 26 });
  private readonly turn = new SmoothedTurn({ noise: [0.012, 0.014, 0.008], calm: 1.2, agile: 90 });
  private faceTime = Number.NEGATIVE_INFINITY;
  private bodyTime = Number.NEGATIVE_INFINITY;
  private sized = false;
  /** How long the shoulders have made sense, 0 to 1, and how the chest hangs below the head. */
  private trust = 1;
  private settled = false;
  private readonly hang = new Vector3();
  private readonly line = new Vector3(1, 0, 0);
  /** How far the hips can be believed, 0 to 1. */
  private hips = 0;
  /** Depth of the shoulders as the network counts it. */
  private level = 0;
  /** Shown share of each part, so nothing pops in or out. */
  private readonly shown = new Float32Array(BODY_SEGMENTS);
  /** Elbow and wrist of both sides: where the last answer came from, and what is left of the step to a new one. */
  private readonly glides = Array.from({ length: 4 }, () => ({
    source: 0,
    last: new Vector3(),
    off: new Vector3(),
  }));
  private readonly turns = Array.from({ length: 4 }, () => new Quaternion());
  /** Milliseconds for which the elbow of each side is not believed. */
  private readonly wary = [0, 0];
  private readonly at = new Float64Array(3);
  private readonly q4 = new Float64Array(4);

  reset() {
    for (const l of this.limbs.values()) {
      l.track.reset();
      l.seen = 0;
    }
    this.head.reset();
    this.turn.reset();
    this.shown.fill(0);
    this.hips = 0;
    this.trust = 1;
    this.settled = false;
    for (const g of this.glides) {
      g.source = 0;
      g.off.set(0, 0, 0);
    }
    this.faceTime = this.bodyTime = Number.NEGATIVE_INFINITY;
    this.sized = this.present = this.anybody = false;
  }

  seeFace(face: FaceSeen, lens: Lens) {
    if (!face.points || !face.head) return;
    const { yaw, pitch, roll } = face.head;
    const q = turned(yaw, pitch, roll);
    const place = locate(face.points, q, lens);
    if (!place) return;
    this.head.push([place.x / place.z, place.y / place.z, Math.log(place.z)], face.time);
    this.turn.push([q.x, q.y, q.z, q.w], face.time);
    this.faceTime = face.time;
  }

  seeBody(body: BodySeen, lens: Lens) {
    const { points: p } = body;
    if (!p) return;
    for (const [j, l] of this.limbs) {
      const o = j * 4;
      const [x, y] = [p[o]!, p[o + 1]!];
      // Outside of the picture the network only guesses.
      const inside = 1 - smoothstep(0.02, 0.22, Math.max(-x, x - 1, -y, y - 1));
      l.seen += (p[o + 3]! * inside - l.seen) * 0.45;
      if (p[o + 3]! < 0.2) continue;
      l.track.push(
        [(x - 0.5) * 2 * lens.tan, ((0.5 - y) * 2 * lens.tan) / lens.aspect, p[o + 2]! * 2 * lens.tan],
        body.time,
        1 + 3 * (1 - p[o + 3]!),
      );
    }
    this.bodyTime = body.time;
  }

  /** Works out the whole body for the camera picture of `time`. `dt` in milliseconds. */
  update(time: number, dt: number, wrists: Wrists) {
    const facing = time - this.faceTime < FORGET && this.head.started;
    const standing = time - this.bodyTime < FORGET;
    this.present = standing && this.seen('shoulder', 0) > 0.35 && this.seen('shoulder', 1) > 0.35;
    if (standing) for (const l of this.limbs.values()) if (l.track.started) l.track.read(time, l.now);

    // The head.
    if (facing) {
      this.head.read(time, this.at);
      const d = Math.exp(this.at[2]!);
      headAt.set(this.at[0]! * d, this.at[1]! * d, -d);
      this.turn.read(time, this.q4);
      headQ.set(this.q4[0]!, this.q4[1]!, this.q4[2]!, this.q4[3]!);
    } else if (this.present) this.guessHead();
    const helmet = facing || (this.present && this.seen('ear', 0) + this.seen('ear', 1) > 0.9);
    this.anybody = helmet || this.present;
    this.put(one('helmet'), helmet, dt, headAt, headQ, HELMET, HELMET, HELMET);
    this.put(one('face'), helmet, dt, headAt, headQ, HELMET, HELMET, HELMET);
    if (!this.present) {
      for (let i = one('neck'); i < BODY_SEGMENTS; i++) this.put(i, false, dt, headAt, headQ, 1, 1, 1);
      return;
    }

    // The shoulders. Their distance from the camera is that of the head, or follows from how wide they look.
    const [r, l] = [this.limb('shoulder', 0), this.limb('shoulder', 1)];
    const wide = Math.hypot(r[0]! - l[0]!, r[1]! - l[1]!, (r[2]! - l[2]!) * 0.6);
    const far = facing ? -headAt.z + BEHIND : (SHOULDERS * this.scale) / Math.max(0.05, wide);
    const lean = (r[2]! - l[2]!) * 0.6 * far;
    this.level = (r[2]! + l[2]!) / 2;
    lift(r, far + lean / 2, right);
    lift(l, far - lean / 2, left);
    middle.addVectors(right, left).multiplyScalar(0.5);
    across.subVectors(right, left);
    const doubt = this.straighten(across);
    if (facing && doubt < 0.1) {
      const size = clamp(across.length() / SHOULDERS, 0.82, 1.3);
      this.scale += (size - this.scale) * (this.sized ? 1 - Math.exp(-dt / 700) : 1);
      this.sized = true;
    }
    const s = this.scale;
    const span = clamp(across.length(), 0.88 * SHOULDERS * s, 1.15 * SHOULDERS * s);
    across.normalize();
    if (facing) {
      // Shoulders stay below the head, whatever arms in front of them make the network believe.
      a.set(headAt.x, headAt.y - NECK * s, headAt.z - BEHIND);
      b.subVectors(middle, a);
      const off = b.length();
      const free = (0.1 - 0.05 * smoothstep(0, 0.4, doubt)) * s;
      if (off > free) b.multiplyScalar(free / off);
      // While the shoulders are in doubt, the chest eases to where it should be. Otherwise it follows at once.
      this.trust = doubt > 0.05 ? 0 : Math.min(1, this.trust + dt / 500);
      const ease = this.settled ? Math.max(this.trust ** 3, 1 - Math.exp(-dt / 260)) : 1;
      this.settled = true;
      this.hang.lerp(b, ease);
      this.line.lerp(across, ease).normalize();
      middle.addVectors(a, this.hang);
      across.copy(this.line);
    }
    right.copy(middle).addScaledVector(across, span / 2);
    left.copy(middle).addScaledVector(across, -span / 2);

    // Upright, unless the hips say otherwise.
    const hips = Math.min(this.seen('hip', 0), this.seen('hip', 1));
    let sure = smoothstep(0.35, 0.7, hips);
    upward.copy(UP);
    if (hips > 0) {
      lift(this.limb('hip', 0), far, a);
      lift(this.limb('hip', 1), far, b);
      hipMiddle.addVectors(a, b).multiplyScalar(0.5);
      hipAcross.subVectors(a, b).normalize();
      c.subVectors(middle, hipMiddle).normalize();
      // Only hips that are where hips can be.
      const long = middle.distanceTo(hipMiddle) / (TRUNK * s);
      if (c.y < 0.82 || hipAcross.x < 0.45 || long < 0.6 || long > 1.4) sure = 0;
    }
    this.hips += (sure - this.hips) * (1 - Math.exp(-dt / 180));
    sure = this.hips < 0.01 ? 0 : this.hips;
    if (sure > 0) upward.lerp(c, sure).normalize();
    frame(across, upward, chestQ);
    this.chest.set(0, -0.09, 0.1).multiplyScalar(s).applyQuaternion(chestQ).add(middle);
    this.put(one('chest'), true, dt, middle, chestQ, span / MODEL_SHOULDERS / 0.955, s, s);

    // The neck joins the two.
    a.set(0, 0.118, 0.002).multiplyScalar(s).applyQuaternion(chestQ).add(middle);
    b.set(0, 0, -0.03).applyQuaternion(headQ).add(headAt).sub(a);
    const reach = b.length();
    follow(chestQ, b.multiplyScalar(1 / (reach || 1)), q);
    this.put(one('neck'), helmet, dt, a, q, s, clamp(reach / 0.114, 0.8 * s, 1.5 * s), s);

    // The hips: where they are seen, or straight below the chest.
    down.set(0, -1, 0).applyQuaternion(chestQ);
    const trunk = sure > 0 ? clamp(middle.distanceTo(hipMiddle) / TRUNK, 0.75 * s, 1.25 * s) : s;
    const tall = s + (trunk - s) * sure;
    if (sure > 0) across.lerp(hipAcross, sure).normalize();
    frame(across, upward, q);
    a.copy(middle).addScaledVector(down, 0.4 * tall);
    this.put(one('pelvis'), true, dt, a, q, s, tall, s);
    q.slerp(chestQ, 0.5);
    b.copy(middle).addScaledVector(down, 0.205 * tall);
    this.put(one('abdomen'), true, dt, b, q, s, tall, s);
    for (let k = 0; k < 2; k++) {
      this.arm(k, far, dt, wrists[k] ?? null);
      this.leg(k, far, dt, sure, tall);
    }
  }

  /** How many times as close a hand has to be so that it lies on the armour and not in it. 1 when it already does. */
  room(joints: ArrayLike<number>) {
    let k = 1;
    for (const j of TOUCH) {
      const far = -joints[j * 3 + 2]!;
      const wall = this.surface(joints[j * 3]! / far, joints[j * 3 + 1]! / far);
      k = Math.min(k, (wall - ROOM) / far);
    }
    return Math.max(NEAREST, k);
  }

  /** Distance of the armour behind a point of the picture, along the line of sight. Infinity beside the body. */
  surface(x: number, y: number) {
    let near = Number.POSITIVE_INFINITY;
    for (const [i, cx, cy, cz, rx, ry, rz] of ROUND) {
      if (this.shown[i]! < 0.5) continue;
      m.fromArray(this.segments, i * 16);
      const e = m.elements;
      // The eye and the line of sight, measured in half sizes of the part.
      let [p, q, r] = [0, 0, -1];
      for (const [k, middle, half] of [
        [0, cx, rx],
        [4, cy, ry],
        [8, cz, rz],
      ] as const) {
        const n = e[k]! ** 2 + e[k + 1]! ** 2 + e[k + 2]! ** 2;
        const from = -(e[k]! * e[12]! + e[k + 1]! * e[13]! + e[k + 2]! * e[14]!) / n;
        const o = (from - middle) / half;
        const d = (e[k]! * x + e[k + 1]! * y - e[k + 2]!) / n / half;
        p += d * d;
        q += o * d;
        r += o * o;
      }
      const root = q * q - p * r;
      if (root > 0) near = Math.min(near, (-q - Math.sqrt(root)) / p);
    }
    return near;
  }

  /** Turns a line between two shoulders back to what a body can do. Returns by how much it was off, in radians. */
  private straighten(line: Vector3) {
    const n = line.length();
    const flat = Math.hypot(line.x, line.z);
    const tilt = Math.atan2(line.y, flat);
    const turn = Math.atan2(-line.z, line.x);
    const [t, u] = [clamp(tilt, -TILT, TILT), clamp(turn, -TURN, TURN)];
    const doubt = Math.max(Math.abs(tilt - t), Math.abs(turn - u));
    // What makes no sense at all says nothing about left or right either.
    const k = 1 - smoothstep(0.15, 0.9, doubt);
    const [side, round] = [t * k, u * k];
    line.set(Math.cos(side) * Math.cos(round), Math.sin(side), -Math.cos(side) * Math.sin(round));
    line.multiplyScalar(n);
    return doubt;
  }

  /** Pushes the matrix of one part, or folds it away. */
  private put(
    i: number,
    there: boolean,
    dt: number,
    at: Vector3,
    turn: Quaternion,
    x: number,
    y: number,
    z: number,
  ) {
    const k = clamp(this.shown[i]! + (there ? dt / 160 : -dt / 240));
    this.shown[i] = k;
    if (k === 0) {
      this.segments.fill(0, i * 16, i * 16 + 16);
      return;
    }
    // While it fades out it stays where it was.
    if (!there) return;
    const e = k * k * (3 - 2 * k);
    m.compose(at, turn, size.set(x * e, y * e, z * e)).toArray(this.segments, i * 16);
  }

  private arm(k: number, far: number, dt: number, hand: ArrayLike<number> | null) {
    const s = this.scale;
    const shoulder = k === 0 ? right : left;
    const outward = c.set(k === 0 ? 1 : -1, 0, 0).applyQuaternion(chestQ);
    const elbowSeen = this.seen('elbow', k) > 0.3;
    if (hand) wrist.set(hand[0]!, hand[1]!, hand[2]!);
    let known = elbowSeen;
    if (elbowSeen) {
      this.bone(shoulder, this.limb('elbow', k), UPPER * s, far, elbow);
      // An elbow that would tear the arm apart is a mistake. The hand is seen much better.
      const torn = elbow.distanceTo(shoulder) > UPPER * TEAR * s;
      if (hand) {
        const wrong = torn || elbow.distanceTo(wrist) > FORE * TEAR * s;
        // Once wrong, it has to be right for a while before it counts again.
        this.wary[k] = wrong ? WARY : Math.max(0, this.wary[k]! - dt);
        known = this.wary[k] === 0;
      } else if (torn)
        elbow
          .sub(shoulder)
          .setLength(UPPER * TEAR * s)
          .add(shoulder);
    }
    if (!known && hand) {
      // At a desk the elbows are below the picture. Shoulder and hand leave only one natural place for them.
      bend(shoulder, wrist, UPPER * s, FORE * s, outward, elbow);
    } else if (!known) {
      elbow.copy(shoulder).addScaledVector(down, UPPER * 0.98 * s);
      elbow.addScaledVector(outward, 0.05 * s);
    }
    const wristSeen = this.seen('wrist', k) > 0.3;
    if (!hand && elbowSeen && wristSeen) this.bone(elbow, this.limb('wrist', k), FORE * s, far, wrist);
    else if (!hand) {
      wrist.copy(elbow).addScaledVector(down, FORE * 0.8 * s);
      wrist.addScaledVector(FRONT, FORE * 0.55 * s);
    }
    // What is known about an arm changes. Its place on screen glides to the better answer.
    this.glide(k * 2, known ? 1 : hand ? 2 : 3, elbow, shoulder, dt);
    this.glide(k * 2 + 1, hand ? 1 : elbowSeen && wristSeen ? 2 : 3, wrist, shoulder, dt);
    this.remember('shoulder', k, shoulder);
    this.remember('elbow', k, elbow);
    this.remember('wrist', k, wrist);

    // Upper arm: the way the chest is turned, swung to where the elbow is.
    a.subVectors(shoulder, elbow);
    const upper = a.length() || 1;
    a.multiplyScalar(1 / upper);
    follow(chestQ, a, armQ);
    this.put(pair('arm', k), true, dt, shoulder, armQ, s, upper / UPPER, s);
    // The shoulder plate goes along a part of the way, but never flips open.
    q.copy(chestQ).slerp(armQ, Math.min(0.45, PLATE / Math.max(0.01, chestQ.angleTo(armQ))));
    this.put(pair('pauldron', k), true, dt, shoulder, this.soften(k, q, dt), s, s, s);

    b.subVectors(elbow, wrist);
    const fore = b.length() || 1;
    b.multiplyScalar(1 / fore);
    follow(armQ, b, foreQ);
    this.put(pair('sleeve', k), true, dt, elbow, foreQ, s, clamp(fore / FORE, 0.45, 1.7), s);
    // The joint turns around its own axle.
    q.copy(armQ).slerp(foreQ, 0.5);
    const angle = Math.acos(clamp(a.dot(b), -1, 1));
    if (angle > 0.25) {
      axle.crossVectors(a, b).normalize();
      if (axle.dot(across) < 0) axle.negate();
      y.addVectors(a, b).normalize();
      frame(axle, y, hinge);
      q.slerp(hinge, smoothstep(0.25, 0.7, angle));
    }
    this.put(pair('elbow', k), true, dt, elbow, this.soften(2 + k, q, dt), s, s, s);
  }

  private leg(k: number, far: number, dt: number, sure: number, tall: number) {
    const s = this.scale;
    const kneeSeen = sure > 0.5 && this.seen('knee', k) > 0.5;
    const ankleSeen = kneeSeen && this.seen('ankle', k) > 0.5;
    if (kneeSeen) {
      lift(this.limb('hip', k), far, hip);
      this.bone(hip, this.limb('knee', k), THIGH * tall, far, knee);
      a.subVectors(hip, knee);
      const n = a.length() || 1;
      follow(chestQ, a.multiplyScalar(1 / n), armQ);
      this.remember('knee', k, knee);
      this.put(pair('thigh', k), true, dt, hip, armQ, s, n / THIGH, s);
    } else this.put(pair('thigh', k), false, dt, hip, armQ, 1, 1, 1);
    if (ankleSeen) {
      this.bone(knee, this.limb('ankle', k), SHIN * tall, far, ankle);
      a.subVectors(knee, ankle);
      const n = a.length() || 1;
      follow(armQ, a.multiplyScalar(1 / n), foreQ);
      this.remember('ankle', k, ankle);
      this.put(pair('shin', k), true, dt, knee, foreQ, s, n / SHIN, s);
      q.copy(armQ).slerp(foreQ, 0.5);
      this.put(pair('knee', k), true, dt, knee, q, s, s, s);
      y.set(0, 1, 0).applyQuaternion(foreQ);
      follow(foreQ, a.copy(UP).lerp(y, 0.4).normalize(), q);
      this.put(pair('foot', k), true, dt, ankle, q, s, s, s);
    } else
      for (const name of ['shin', 'knee', 'foot'] as const)
        this.put(pair(name, k), false, dt, hip, armQ, 1, 1, 1);
  }

  /** The far end of a bone of known length. What the picture does not show of it points to the camera, or away. */
  private bone(from: Vector3, to: ArrayLike<number>, length: number, far: number, out: Vector3) {
    // Depth of the network, relative to the hips, is only good enough to say which way.
    const there = far + (to[2]! - this.level) * far * 0.6;
    const toCamera = clamp((-from.z - there) / (length * 0.5), -1, 1);
    let d = -from.z;
    for (let i = 0; i < 3; i++) {
      const flat = Math.hypot(to[0]! * d - from.x, to[1]! * d - from.y);
      const deep = Math.sqrt(Math.max(0, length * length - flat * flat));
      d = Math.max(0.18, -from.z - deep * toCamera);
    }
    out.set(to[0]! * d, to[1]! * d, -d);
  }

  /** Plates over a joint turn softly: their exact turn shows less than a twitch would. */
  private soften(i: number, to: Quaternion, dt: number) {
    const now = this.turns[i]!;
    return now.slerp(to, this.shown[pair('arm', i % 2)] ? 1 - Math.exp(-dt / 70) : 1);
  }

  private glide(i: number, source: number, at: Vector3, from: Vector3, dt: number) {
    const g = this.glides[i]!;
    g.off.multiplyScalar(Math.exp(-dt / 110));
    // `last` and `off` together are what was on screen, seen from the shoulder.
    if (g.source && g.source !== source) g.off.add(g.last).add(from).sub(at);
    g.source = source;
    g.last.copy(at).sub(from);
    at.add(g.off);
  }

  private guessHead() {
    const [r, l, n] = [this.limb('ear', 0), this.limb('ear', 1), this.limbs.get(NOSE)!.now];
    const far = Math.max(0.3, -this.chest.z);
    a.set(r[0]! - l[0]!, r[1]! - l[1]!, 0);
    const roll = Math.atan2(a.y, Math.max(1e-3, Math.abs(a.x)));
    const x = (r[0]! + l[0]!) / 2;
    const yaw = Math.asin(clamp(((n[0]! - x) * far) / 0.1, -0.95, 0.95));
    headQ.copy(turned(yaw / RAD, 0, roll / RAD));
    headAt.set(x * far, ((r[1]! + l[1]!) / 2) * far, -far);
  }

  private limb(name: Joint, k: number) {
    return this.limbs.get(JOINTS[name][k]!)!.now;
  }

  private seen(name: Joint, k: number) {
    const l = this.limbs.get(JOINTS[name][k]!)!;
    return l.track.started ? l.seen : 0;
  }

  private remember(name: string, k: number, at: Vector3) {
    const key = `${name}${k}`;
    this.joints[key] ??= new Vector3();
    this.joints[key].copy(at);
  }
}

const FRONT = new Vector3(0, 0, 1);
const m = new Matrix4();
const q = new Quaternion();
const armQ = new Quaternion();
const foreQ = new Quaternion();
const hinge = new Quaternion();
const swing = new Quaternion();
const chestQ = new Quaternion();
const headQ = new Quaternion();
const headAt = new Vector3();
const right = new Vector3();
const left = new Vector3();
const middle = new Vector3();
const across = new Vector3();
const upward = new Vector3();
const down = new Vector3();
const hipMiddle = new Vector3();
const hipAcross = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const hip = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const y = new Vector3();
const z = new Vector3();
const axle = new Vector3();
const size = new Vector3();
const heading = new Vector3();

/** A point of the picture at a distance along the line of sight. */
const lift = (p: ArrayLike<number>, far: number, out: Vector3) => out.set(p[0]! * far, p[1]! * far, -far);

/** The rotation with this x axis and a y axis as close as possible to `up`. */
function frame(x: Vector3, up: Vector3, out: Quaternion) {
  z.crossVectors(x, up).normalize();
  heading.crossVectors(z, x);
  return out.setFromRotationMatrix(m.makeBasis(x, heading, z));
}

/** Swings a rotation the shortest way, until its y axis is `up`. */
function follow(from: Quaternion, up: Vector3, out: Quaternion) {
  heading.set(0, 1, 0).applyQuaternion(from);
  swing.setFromUnitVectors(heading, up);
  return out.copy(from).premultiply(swing);
}

/** The elbow of an arm whose two ends are known: it hangs down, and a little out. */
function bend(from: Vector3, to: Vector3, upper: number, fore: number, outward: Vector3, out: Vector3) {
  y.subVectors(to, from);
  const d = clamp(y.length(), 0.08, (upper + fore) * 0.995);
  y.normalize();
  const along = (upper * upper - fore * fore + d * d) / (2 * d);
  z.copy(outward).multiplyScalar(0.45).sub(UP);
  z.addScaledVector(y, -z.dot(y)).normalize();
  const aside = Math.sqrt(Math.max(0, upper * upper - along * along));
  out.copy(from).addScaledVector(y, along).addScaledVector(z, aside);
}

const spin = [new Float64Array(4), new Float64Array(4), new Float64Array(4), new Float64Array(4)] as const;

/** Degrees as the face network counts them: first the roll, then the pitch, then the yaw. */
export function turned(yaw: number, pitch: number, roll: number) {
  const [ry, rx, rz, all] = spin;
  qMul(all, qExp(rx, pitch * RAD, 0, 0), qExp(rz, 0, 0, roll * RAD));
  const o = qMul(rz, qExp(ry, 0, yaw * RAD, 0), all);
  return new Quaternion(o[0], o[1], o[2], o[3]);
}

/** Where the head is, from the points of the face: the least squares solution for its distance and direction. */
export function locate(points: ArrayLike<number>, turn: Quaternion, { tan, aspect }: Lens) {
  // For each point: x + r.x = u (d - r.z), and the same for y. Three unknowns, solved for d first.
  const n = FACE.length;
  const rows = FACE.map(([i, px, py, pz]) => {
    const r = new Vector3(px, py, pz).applyQuaternion(turn);
    const u = (points[i * 3]! - 0.5) * 2 * tan;
    const v = ((0.5 - points[i * 3 + 1]!) * 2 * tan) / aspect;
    return { u, v, e: r.x + u * r.z, f: r.y + v * r.z };
  });
  const mean = (k: 'u' | 'v' | 'e' | 'f') => rows.reduce((t, row) => t + row[k], 0) / n;
  const [u, v, e, f] = [mean('u'), mean('v'), mean('e'), mean('f')];
  let top = 0;
  let bottom = 0;
  for (const row of rows) {
    top += (row.u - u) * (row.e - e) + (row.v - v) * (row.f - f);
    bottom += (row.u - u) ** 2 + (row.v - v) ** 2;
  }
  const far = top / bottom;
  if (!(far > 0.12 && far < 8)) return null;
  return { x: u * far - e, y: v * far - f, z: far };
}
