// Lets a hand use the interface itself: point to aim, pinch and release to press, or hold still to choose.

import { Approach, type HandFeatures, released, touching } from './gestures.ts';
import { Pointer } from './pointer.ts';

export interface AirHit<T> {
  target: T;
  /** Holding still over it for this many milliseconds presses it. 0 disables that. */
  dwell: number;
}

export interface AirState<T> {
  visible: boolean;
  x: number;
  y: number;
  target: T | null;
  pressed: boolean;
  /** 0 to 1 while holding still. */
  dwell: number;
}

/** A press that lasts longer than this was not meant as a click. */
const LONGEST = 1650;
const FORGET = 225;

export class AirCursor<T> {
  readonly pointer = new Pointer();
  readonly state: AirState<T> = { visible: false, x: 0, y: 0, target: null, pressed: false, dwell: 0 };
  private readonly approach = new Approach();
  private seen = Number.NEGATIVE_INFINITY;
  private began = 0;
  private since = 0;
  private loose = 0;

  reset() {
    Object.assign(this.state, { visible: false, target: null, pressed: false, dwell: 0 });
    this.seen = Number.NEGATIVE_INFINITY;
    this.loose = 0;
    this.approach.reset();
    this.pointer.reset();
  }

  /**
   * Handles one camera frame. `hit` finds what is under a point of the window (0..1 in both directions).
   * Returns the target to press, or null.
   */
  update(
    f: HandFeatures,
    image: Float32Array,
    aspect: number,
    time: number,
    hit: (x: number, y: number) => AirHit<T> | null,
  ): T | null {
    const s = this.state;
    if (f.tucked) {
      this.reset();
      return null;
    }
    if (s.pressed) {
      if (time - this.began > LONGEST) {
        this.reset();
        return null;
      }
      if (!released(f)) this.loose = 0;
      else if (f.pinch >= 0.56 || ++this.loose >= 2) {
        const target = s.target;
        s.pressed = false;
        s.target = null;
        this.since = time;
        this.approach.reset();
        this.loose = 0;
        return target;
      }
      return null;
    }
    if (touching(f) && s.target !== null && time - this.seen < 320) {
      s.pressed = true;
      s.dwell = 0;
      this.began = time;
      return null;
    }
    const closing = this.approach.hold(f.pinch, time);
    if (closing && s.target !== null && time - this.seen < 300) return null;
    if (!f.extended[0] || f.pinch < 0.45 || f.open || f.three || f.two) {
      if (time - this.seen > FORGET) this.reset();
      return null;
    }
    this.seen = time;
    this.pointer.push(this.pointer.aim(image, aspect), time);
    const p = this.pointer.read(time);
    const found = hit(p.x, p.y);
    if ((found?.target ?? null) !== s.target) {
      s.target = found?.target ?? null;
      this.since = time;
    }
    s.visible = true;
    s.dwell = found?.dwell ? Math.min(1, (time - this.since) / found.dwell) : 0;
    if (s.dwell < 1) return null;
    const target = s.target;
    s.dwell = 0;
    this.since = time + 500;
    return target;
  }

  /** Moves the visible cursor between camera frames. */
  glide(time: number) {
    if (!this.state.visible || !this.pointer.active || this.state.pressed) return;
    const p = this.pointer.read(time);
    this.state.x = p.x;
    this.state.y = p.y;
  }
}
