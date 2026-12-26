// What a single hand is doing in one frame.

import { clamp, dist3, type Vec } from './math.ts';

export interface HandFeatures {
  /** 0 straight to 1 folded: thumb, index, middle, ring, little finger. */
  curl: number[];
  /** Straight and pointing away from the wrist: index, middle, ring, little finger. */
  extended: [boolean, boolean, boolean, boolean];
  /** Gap between the thumb and the index or middle fingertip, in palm sizes. Touching is about 0.3. */
  pinch: number;
  middlePinch: number;
  point: boolean;
  two: boolean;
  /** Two fingers, clearly spread. */
  v: boolean;
  three: boolean;
  open: boolean;
  fist: boolean;
  /**
   * A fist and nothing else. Its thumb often touches the index finger, as in a pinch with a closed hand, but then
   * the fingertip lies next to its own knuckle. Out of 5000 random pinches, 15 look like this.
   */
  tucked: boolean;
  /** Stretched away from the palm. */
  thumb: boolean;
}

/** Bend at joint b, in degrees. 180 is straight. */
function angle(w: Vec, a: number, b: number, c: number) {
  let dot = 0;
  let p = 0;
  let q = 0;
  for (let k = 0; k < 3; k++) {
    const u = w[a * 3 + k]! - w[b * 3 + k]!;
    const v = w[c * 3 + k]! - w[b * 3 + k]!;
    dot += u * v;
    p += u * u;
    q += v * v;
  }
  return (Math.acos(clamp(dot / Math.sqrt(p * q + 1e-18), -1, 1)) * 180) / Math.PI;
}

/** `image` is 21 x 3 with x and y as fractions of the image; `aspect` is its width divided by its height. */
export function features(world: Vec, image: Vec, aspect: number): HandFeatures {
  const palm = Math.max(1e-5, (dist3(world, 5, world, 17) + dist3(world, 0, world, 9) * 0.83) / 2);
  const ratio = (a: number, b: number) => dist3(world, a, world, b) / palm;
  const curl = [1, 5, 9, 13, 17].map((i) =>
    clamp((356 - angle(world, i, i + 1, i + 2) - angle(world, i + 1, i + 2, i + 3)) / 152),
  );
  const extended = [5, 9, 13, 17].map(
    (i, k) => curl[k + 1]! < 0.36 && ratio(i + 3, 0) > ratio(i + 1, 0) * 1.06,
  ) as HandFeatures['extended'];

  // When fingertips touch, the depth estimate often puts them on different planes. The distance seen in the
  // image is more reliable there, as long as the depth does not clearly disagree.
  const flat = (i: number, j: number) =>
    Math.hypot((image[i * 3]! - image[j * 3]!) * aspect, image[i * 3 + 1]! - image[j * 3 + 1]!);
  const span = Math.max(1e-3, flat(5, 17), flat(0, 9) * 0.8);
  const deep = ratio(4, 8);
  const pinch = Math.min(deep, Math.max(flat(4, 8) / span, deep * 0.6));
  const middlePinch = ratio(4, 12);

  const [i, m, r, l] = extended;
  const fist = !i && !m && !r && !l && curl.slice(1).every((f) => f > 0.43) && ratio(8, 0) < 1.19;
  const two = i && m && !r && !l;
  return {
    curl,
    extended,
    pinch,
    middlePinch,
    point: i && !m && !r && !l,
    two,
    v: two && ratio(8, 12) > 0.48,
    three: i && m && r && !l,
    open: i && m && r && l,
    fist,
    tucked: fist && curl[1]! > 0.86 && curl[2]! > 0.8 && ratio(8, 5) < 0.56,
    thumb: curl[0]! < 0.42 && ratio(4, 17) > ratio(2, 17) * 1.08,
  };
}

/** How many fingers somebody holds up. */
export const fingers = (f: HandFeatures) => f.extended.filter(Boolean).length + (f.thumb ? 1 : 0);

export const touching = (f: HandFeatures) => f.pinch <= 0.32;
export const released = (f: HandFeatures) => f.pinch >= 0.48;

export type Sign =
  | 'Pinch'
  | 'Fist'
  | 'V sign'
  | 'Two fingers'
  | 'Three fingers'
  | 'Open palm'
  | 'Point'
  | 'Thumb up'
  | 'Relaxed';

/** A name for the current pose. The network's own classifier decides only what geometry leaves open. */
export function nameSign(f: HandFeatures, network: string, confidence: number): Sign {
  if (f.pinch < 0.31 && !f.tucked) return 'Pinch';
  if (f.fist) return network === 'Thumb_Up' && confidence > 0.55 ? 'Thumb up' : 'Fist';
  if (f.v) return 'V sign';
  if (f.two) return 'Two fingers';
  if (f.three) return 'Three fingers';
  if (f.open) return 'Open palm';
  if (f.point) return 'Point';
  return 'Relaxed';
}

/** Notices the moment fingers start to close, so the pointer can hold still before the click lands. */
export class Approach {
  private last: number | null = null;
  private until = 0;

  reset() {
    this.last = null;
    this.until = 0;
  }

  hold(pinch: number, time: number) {
    const last = this.last;
    this.last = pinch;
    if (pinch > 0.92 || pinch > (last ?? 0) + 0.08) this.until = 0;
    else if (last !== null && last - pinch > 0.085 && pinch < 0.89) this.until = time + 75;
    return time < this.until;
  }
}

/** Fires once after a pose has been held long enough. `progress` runs from 0 to 1 for the display. */
export class Hold {
  progress = 0;
  name = '';
  private since = 0;

  reset() {
    this.progress = 0;
    this.name = '';
  }

  /** Returns true on the frame the hold completes. Call `reset` when the pose ends. */
  update(name: string, time: number, duration: number) {
    if (this.name !== name) {
      this.name = name;
      this.since = time;
    }
    this.progress = clamp((time - this.since) / duration);
    if (this.progress < 1) return false;
    this.reset();
    return true;
  }
}
