// Maps a fingertip in the camera image to a position on the screen, and smooths it.

import { Smoothed, type Tuning } from './filter.ts';
import { clamp, type Vec } from './math.ts';

export const REACH = [1, 1.4, 1.75, 2.25, 2.75, 3.5, 4.25, 5] as const;
export const DEFAULT_REACH = 3.5;

/** The area of the image that covers the whole screen at reach 1, in image heights, and its centre. */
const WIDTH = 0.907;
const HEIGHT = 0.59;
const CENTRE_Y = 0.34;
/** Landmark jitter in image heights. */
const NOISE = 0.00054;

export interface PointerState {
  x: number;
  y: number;
}

export class Pointer {
  reach: number = DEFAULT_REACH;
  private track!: Smoothed;
  private readonly out = new Float64Array(2);

  constructor() {
    this.setReach(DEFAULT_REACH);
  }

  setReach(reach: number) {
    this.reach = clamp(reach, 1, 5);
    const nx = (NOISE * this.reach) / WIDTH;
    const ny = (NOISE * this.reach) / HEIGHT;
    const tuning: Tuning = { noise: [nx, ny], calm: nx * 17, agile: (21 * this.reach) / WIDTH };
    this.track = new Smoothed(tuning);
  }

  /** Screen position of the index finger, not limited to the screen. `image` is mirrored. */
  aim(image: Vec, aspect: number): PointerState {
    // The three outer joints together shake less than the fingertip alone.
    const x = image[24]! * 0.6 + image[21]! * 0.22 + image[18]! * 0.18;
    const y = image[25]! * 0.6 + image[22]! * 0.22 + image[19]! * 0.18;
    return {
      x: 0.5 + ((x - 0.5) * aspect * this.reach) / WIDTH,
      y: 0.5 + ((y - CENTRE_Y) * this.reach) / HEIGHT,
    };
  }

  get active() {
    return this.track.started;
  }

  reset() {
    this.track.reset();
  }

  push(p: PointerState, time: number) {
    this.track.push([clamp(p.x, -0.08, 1.08), clamp(p.y, -0.08, 1.08)], time);
  }

  /** Where the pointer should be at `time`, limited to the screen. */
  read(time: number): PointerState {
    this.track.read(time, this.out);
    return { x: clamp(this.out[0]!), y: clamp(this.out[1]!) };
  }
}
