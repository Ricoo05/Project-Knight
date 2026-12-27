// Decides which detection is which hand from frame to frame.
//
// The network labels hands left or right and sometimes changes its mind, reports one hand twice, or invents a
// second one. In the dark, or when a hand moves fast, it also loses hands that are still there. Identity here follows
// motion first and labels second. A new hand has to prove itself for a few frames, so a phantom never gets a glove,
// and a hand that everybody knows may be missing for a while without becoming a stranger.

import { clamp } from './math.ts';

export type Side = 'left' | 'right';

export interface Detection {
  /** The person's own hand, as labelled by the network for this frame. */
  side: Side;
  score: number;
  /** 21 x (x, y, z). x and y are 0..1 in the mirrored image, z is relative depth in units of x. */
  image: Float32Array;
  /** 21 x (x, y, z) in metres: x right in the mirrored image, y up, z towards the viewer. */
  world: Float32Array;
  /** Gesture named by the network, and its confidence. */
  sign: string;
  signScore: number;
}

export interface Track {
  id: number;
  side: Side;
  detection: Detection;
  /** Capture time of the last detection in milliseconds. */
  time: number;
  /** Frames with a detection since the track began. */
  age: number;
  /** True when no frame has confirmed this hand yet. */
  tentative: boolean;
  /** Set on the first frame of a new identity: smoothing must start over. */
  fresh: boolean;
}

interface State extends Track {
  vx: number;
  vy: number;
  /** Evidence for the right hand (positive) or the left one. */
  vote: number;
  span: number;
}

const PALM = [0, 5, 9, 13, 17];
/** How long a hand may be missing before its identity is forgotten: one that just appeared, and a familiar one. */
const MEMORY = 200;
const LOYALTY = 900;
/** Frames that make a hand familiar. */
const FAMILIAR = 6;
/** Frames before a hand is believed. */
const PROOF = 3;
/** After a gap this long, the old movement says nothing about the new one. */
const LAPSE = 250;
/** Hand sizes a hand may move between two frames before it is taken for another one. */
const LEAP = 1.1;

const at = (d: Detection, i: number, aspect: number): [number, number] => [
  d.image[i * 3]! * aspect,
  d.image[i * 3 + 1]!,
];
const gap = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!);

export class HandTracker {
  private tracks: State[] = [];
  private nextId = 1;

  reset() {
    this.tracks = [];
  }

  /** Returns the hands seen in this frame. `aspect` is image width divided by height. */
  update(found: readonly Detection[], time: number, aspect: number): Track[] {
    this.tracks = this.tracks.filter((t) => time - t.time < (t.age >= FAMILIAR ? LOYALTY : MEMORY));
    let list = found.slice(0, 2);
    if (list.length === 2 && this.same(list[0]!, list[1]!, aspect)) {
      const [a, b] = list as [Detection, Detection];
      const owner = this.tracks[0];
      const keep = owner
        ? this.cost(owner, a, time, aspect) <= this.cost(owner, b, time, aspect)
          ? a
          : b
        : a.score >= b.score
          ? a
          : b;
      list = [keep];
    }

    const pairs = this.assign(list, time, aspect);
    const seen: State[] = [];
    list.forEach((d, i) => {
      const old = pairs[i];
      const state = old ? this.follow(old, d, time, aspect) : this.begin(d, time, aspect);
      if (!old) this.tracks.push(state);
      seen.push(state);
    });
    // A tentative hand that skips a frame was a phantom.
    this.tracks = this.tracks.filter((t) => !t.tentative || t.time === time);
    this.settleSides();
    return seen.filter((t) => !t.tentative);
  }

  private begin(detection: Detection, time: number, aspect: number): State {
    return {
      id: this.nextId++,
      side: detection.side,
      detection,
      time,
      age: 1,
      tentative: true,
      fresh: true,
      vx: 0,
      vy: 0,
      vote: detection.side === 'right' ? 1 : -1,
      span: this.span(detection, aspect),
    };
  }

  private follow(t: State, d: Detection, time: number, aspect: number): State {
    const dt = time - t.time;
    if (dt > LAPSE) t.vx = t.vy = 0;
    else if (dt > 4) {
      let x = 0;
      let y = 0;
      for (const i of PALM) {
        const p = at(d, i, aspect);
        const q = at(t.detection, i, aspect);
        x += (p[0] - q[0]) / PALM.length;
        y += (p[1] - q[1]) / PALM.length;
      }
      t.vx += (clamp(x / dt, -0.006, 0.006) - t.vx) * 0.7;
      t.vy += (clamp(y / dt, -0.006, 0.006) - t.vy) * 0.7;
    }
    t.fresh = dt > LAPSE;
    t.detection = d;
    t.time = time;
    t.age++;
    t.span += (this.span(d, aspect) - t.span) * 0.3;
    t.vote = clamp(t.vote + (d.side === 'right' ? 1 : -1) * d.score * 0.6, -5, 5);
    if (t.tentative && t.age >= PROOF) {
      t.tentative = false;
      t.fresh = true;
    }
    return t;
  }

  /** Two hands are never both left or both right. The better supported track keeps its side. */
  private settleSides() {
    const [a, b] = this.tracks;
    if (!a) return;
    const flip = (t: State) => {
      if (t.vote > 2.2) t.side = 'right';
      else if (t.vote < -2.2) t.side = 'left';
    };
    if (!b) {
      flip(a);
      return;
    }
    const [strong, weak] =
      Math.abs(a.vote) + a.age * 0.02 >= Math.abs(b.vote) + b.age * 0.02 ? [a, b] : [b, a];
    if (a.side === b.side) weak.side = strong.side === 'right' ? 'left' : 'right';
  }

  private span(d: Detection, aspect: number) {
    return Math.max(0.02, gap(at(d, 0, aspect), at(d, 9, aspect)), gap(at(d, 5, aspect), at(d, 17, aspect)));
  }

  /** How badly a detection fits a track, in hand sizes. */
  private cost(t: State, d: Detection, time: number, aspect: number) {
    const dt = Math.min(100, time - t.time);
    let off = 0;
    for (const i of PALM) {
      const p = at(t.detection, i, aspect);
      const q = at(d, i, aspect);
      off += Math.hypot(p[0] + t.vx * dt - q[0], p[1] + t.vy * dt - q[1]) / PALM.length;
    }
    // Crossing hands can share a wrist position. The line of the knuckles still tells them apart.
    const u = [
      at(t.detection, 5, aspect),
      at(t.detection, 17, aspect),
      at(d, 5, aspect),
      at(d, 17, aspect),
    ] as const;
    const turn = Math.hypot(u[0][0] - u[1][0] - u[2][0] + u[3][0], u[0][1] - u[1][1] - u[2][1] + u[3][1]);
    // The longer it was away, the further it may have gone.
    const reach = 1 + Math.max(0, time - t.time - 70) / 250;
    return off / t.span / reach + Math.min(0.35, (turn / t.span) * 0.4) + (t.side === d.side ? 0 : 0.18);
  }

  private assign(list: Detection[], time: number, aspect: number): (State | undefined)[] {
    const tracks = this.tracks;
    const c = (t: State | undefined, d: Detection | undefined) =>
      t && d ? Math.min(LEAP, this.cost(t, d, time, aspect)) : LEAP;
    const pick = (t: State | undefined, d: Detection) => (c(t, d) < LEAP ? t : undefined);
    const [a, b] = list;
    const [u, v] = tracks;
    if (!a) return [];
    if (!b) return [c(u, a) <= c(v, a) ? pick(u, a) : pick(v, a)];
    return c(u, a) + c(v, b) <= c(v, a) + c(u, b) ? [pick(u, a), pick(v, b)] : [pick(v, a), pick(u, b)];
  }

  /** One hand reported twice: the palms coincide and most joints match. */
  private same(a: Detection, b: Detection, aspect: number) {
    const span = Math.max(this.span(a, aspect), this.span(b, aspect));
    if (
      gap(at(a, 0, aspect), at(b, 0, aspect)) > 0.34 * span ||
      gap(at(a, 9, aspect), at(b, 9, aspect)) > 0.3 * span
    )
      return false;
    let matches = 0;
    for (let i = 0; i < 21; i++) if (gap(at(a, i, aspect), at(b, i, aspect)) < 0.28 * span) matches++;
    return matches >= 14;
  }
}
