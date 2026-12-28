// One tracked hand over time. Poses arrive with the camera; the screen asks where the hand is at any moment.

import { Smoothed, SmoothedTurn } from './filter.ts';
import { ANGLES, LIMITS } from './hand-model.ts';
import type { HandPose } from './hand-solver.ts';
import { clamp, smoothstep } from './math.ts';

/** Landmark noise on the image plane, of log distance, of orientation and of joint angles. */
const PLANE = 0.0006;
const DISTANCE = 0.009;
const TILT = 0.035;
const ROLL = 0.016;
const BEND = 0.04;
/** The armour is large on screen, and a trembling one looks worse than a slightly late one. */
const heal = 0.027;
/**
 * Where the hand is matters most: armour that trails it is seen at once. These numbers were found on recordings of the
 * real network with known positions. Less agile and quicker to follow, it trails and trembles less than the reverse.
 */
const swift = 0.014;
const coast = 0.2;

/**
 * How far to trust the depth, tilt and fingers of one picture. When the network cannot even tell left from right, or
 * the hand is smeared by its own speed, it guesses them. `speed` is in picture widths per second.
 */
export const doubtful = (score: number, speed: number) =>
  1 + 2.2 * (1 - smoothstep(0.55, 0.9, score)) + 1.2 * smoothstep(0.25, 1.2, speed);

export class HandEstimate {
  // The position on the image is known far better than the distance, so they are smoothed separately.
  private readonly plane = new Smoothed({
    noise: [PLANE, PLANE],
    calm: PLANE * 17,
    agile: 8,
    heal: swift,
    coast,
  });
  private readonly distance = new Smoothed({ noise: [DISTANCE], calm: DISTANCE * 9, agile: 60, heal });
  private readonly turn = new SmoothedTurn({
    noise: [TILT, TILT, ROLL],
    calm: ROLL * 5,
    agile: 40,
    patient: true,
    heal: 0.02,
    coast,
  });
  private readonly bend = Array.from({ length: 5 }, (_, f) => {
    const n = f === 0 ? 5 : 4;
    return new Smoothed({
      noise: new Array(n).fill(BEND),
      calm: BEND * 12,
      // A finger is small and the network often wrong about it: a bold forecast would throw it about.
      agile: 200,
      coast: 0.12,
      heal: 0.01,
    });
  });
  private readonly uv = new Float64Array(2);
  private readonly d = new Float64Array(1);
  private readonly pose: HandPose = {
    position: new Float64Array(3),
    rotation: Float64Array.of(0, 0, 0, 1),
    angles: new Float64Array(ANGLES),
    error: 0,
  };

  get time() {
    return this.plane.time;
  }

  reset() {
    for (const t of [this.plane, this.distance, this.turn, ...this.bend]) t.reset();
  }

  /** `doubt` is how many times worse than usual this pose may be, see `doubtful`. */
  push(pose: HandPose, time: number, doubt = 1) {
    const z = -pose.position[2]!;
    this.plane.push([pose.position[0]! / z, pose.position[1]! / z], time);
    this.distance.push([Math.log(z)], time, doubt);
    this.turn.push(pose.rotation, time, doubt);
    let k = 0;
    for (const f of this.bend) {
      f.push(pose.angles.subarray(k, k + f.value.length), time, doubt);
      k += f.value.length;
    }
    this.pose.error = pose.error;
  }

  /** The pose at `time`. The returned object is reused by the next call. */
  read(time: number): HandPose {
    const { pose, uv, d } = this;
    this.plane.read(time, uv);
    this.distance.read(time, d);
    const z = Math.exp(d[0]!);
    pose.position[0] = uv[0]! * z;
    pose.position[1] = uv[1]! * z;
    pose.position[2] = -z;
    this.turn.read(time, pose.rotation);
    let k = 0;
    for (const f of this.bend) {
      f.read(time, pose.angles.subarray(k, k + f.value.length));
      k += f.value.length;
    }
    // No forecast bends a finger further than it goes.
    for (let i = 0; i < ANGLES; i++) pose.angles[i] = clamp(pose.angles[i]!, LIMITS[i]![0], LIMITS[i]![1]);
    return pose;
  }

  /** Metres per second towards the camera. */
  get approach() {
    return -this.distance.filter.rate[0]! * Math.exp(this.distance.value[0]!);
  }

  /** How fast the hand crosses the image, in image-plane units per second. */
  get speed() {
    return Math.hypot(this.plane.filter.rate[0]!, this.plane.filter.rate[1]!);
  }
}
