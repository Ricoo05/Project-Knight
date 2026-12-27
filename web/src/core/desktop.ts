// Turns hands into mouse actions for Windows.
//
//   V sign, held            take control            fist, held          stop
//   index finger            move                   open palm           pause
//   thumb + index           click, twice = double  hold and move       drag
//   thumb + middle          right click            two fingers up/down scroll
//   both hands apart        zoom                   three fingers, held keyboard
//
// The rules err on the side of doing nothing. A pointer freezes while fingers close, a click needs a clear
// pointing pose first, and anything ambiguous pauses.

import { Approach, type HandFeatures, Hold, released, touching } from './gestures.ts';
import { clamp } from './math.ts';
import { Pointer } from './pointer.ts';
import type { Side } from './tracker.ts';

export type DesktopAction =
  | { type: 'arm'; on: boolean; why: 'gesture' | 'fist' | 'away' }
  | { type: 'click' | 'right' | 'down' | 'up' | 'keyboard' }
  | { type: 'finish' }
  | { type: 'studio' }
  | { type: 'scroll' | 'zoom'; step: 1 | -1 };

export interface ControlHand {
  side: Side;
  features: HandFeatures;
  /** 21 x 3, mirrored image fractions. */
  image: Float32Array;
}

export interface ControlStatus {
  label: string;
  /** 0 to 1 while a pose has to be held. */
  progress: number;
}

/** Hands may leave the picture this long before control ends. */
const AWAY = 2000;
/** A shorter absence, in milliseconds, is a mistake of the network and interrupts nothing. */
const MISSING = 260;

export class DesktopControl {
  readonly pointer = new Pointer();
  armed = false;
  /** The small window is showing: an open palm brings the full one back. */
  compact = false;
  /** 0 with open fingers to 1 when they touch, for the ring around the pointer. */
  grip = 0;
  private readonly send: (action: DesktopAction) => void;
  private readonly hold = new Hold();
  private readonly approach = new Approach();
  private side: Side | '' = '';
  private seen = 0;
  /** Nothing is acted on before this time, so one gesture cannot trigger two things. */
  private quiet = 0;
  private press: '' | 'click' | 'right' = '';
  private pressed = 0;
  private dragging = false;
  private anchor: { x: number; y: number; px: number; py: number } | null = null;
  /** Pointing happened a moment ago, so a pinch now means a click. */
  private aimed = false;
  private aimedAt = 0;
  private steady = 0;
  private loose = 0;
  private reopen = false;
  private tapped = Number.NEGATIVE_INFINITY;
  private shown = false;
  private finished = false;
  private scrollFrom: number | null = null;
  private scrolled = 0;
  private spread: { gap: number; palm: number } | null = null;
  private zoomed = 0;
  private pairGap: number | null = null;

  constructor(send: (action: DesktopAction) => void) {
    this.send = send;
  }

  setArmed(on: boolean, time: number) {
    this.reset();
    this.armed = on;
    this.seen = time;
    this.quiet = time + (on ? 140 : 470);
  }

  private reset() {
    if (this.dragging) this.send({ type: 'up' });
    this.dragging = false;
    this.press = '';
    this.aimed = false;
    this.steady = 0;
    this.loose = 0;
    this.reopen = false;
    this.tapped = Number.NEGATIVE_INFINITY;
    this.shown = false;
    this.scrollFrom = null;
    this.spread = null;
    this.pairGap = null;
    this.hold.reset();
    this.approach.reset();
    this.pointer.reset();
  }

  update(hands: readonly ControlHand[], time: number, aspect: number): ControlStatus {
    if (!hands.length) return this.absent(time);
    const lead = hands.length === 1 ? hands[0]! : this.leader(hands);
    if (!lead) return this.both(hands, time, aspect);
    this.pairGap = null;
    if (lead.side !== this.side || time - this.seen > MISSING) this.reset();
    this.side = lead.side;
    this.seen = time;
    return this.armed ? this.control(lead, time, aspect) : this.idle(lead, time);
  }

  private absent(time: number): ControlStatus {
    if (time - this.seen > MISSING && (this.side || this.pairGap !== null)) {
      this.reset();
      this.side = '';
    }
    if (this.armed && time - this.seen > AWAY) {
      this.setArmed(false, time);
      this.send({ type: 'arm', on: false, why: 'away' });
    }
    return { label: this.armed ? 'Paused' : 'No hand', progress: 0 };
  }

  /** With two hands visible, a single active one leads. A resting second hand must not interrupt a click. */
  private leader(hands: readonly ControlHand[]): ControlHand | null {
    if (hands.some((h) => h.features.tucked)) return null;
    const active = hands.filter(
      ({ features: f }) => !f.open && (f.point || f.pinch < 0.49 || f.two || f.three),
    );
    if (active.length === 1) return active[0]!;
    if (!active.length && !hands.every((h) => h.features.open))
      return hands.find((h) => h.side === this.side) ?? null;
    return null;
  }

  /** Not in control: only the poses that start something. */
  private idle({ features: f }: ControlHand, time: number): ControlStatus {
    if (time < this.quiet) return { label: 'Tracking', progress: 0 };
    if (f.pinch > 0.43) this.finished = false;
    if (f.v && f.pinch > 0.4) {
      if (this.hold.update('arm', time, 1500)) {
        this.setArmed(true, time);
        this.quiet = time + 900;
        this.send({ type: 'arm', on: true, why: 'gesture' });
      }
      return { label: 'Taking control', progress: this.hold.progress };
    }
    if (!this.finished && !f.fist && f.pinch < 0.285) {
      if (this.hold.update('finish', time, 780)) {
        this.finished = true;
        this.send({ type: 'finish' });
      }
      return { label: 'Next finish', progress: this.hold.progress };
    }
    if (this.compact && f.open) {
      if (this.hold.update('studio', time, 1250)) this.send({ type: 'studio' });
      return { label: 'Opening Knight', progress: this.hold.progress };
    }
    this.hold.reset();
    return { label: 'Tracking', progress: 0 };
  }

  private control(hand: ControlHand, time: number, aspect: number): ControlStatus {
    const { features: f, image } = hand;
    const status = (label: string): ControlStatus => ({ label, progress: this.hold.progress });
    const closing = this.approach.hold(f.pinch, time);
    this.grip = this.press ? 1 : clamp((0.85 - f.pinch) / 0.53);
    if (time < this.quiet) return status('Ready');

    const at = this.pointer.aim(image, aspect);
    const pointing = f.point && f.pinch > (this.steady ? 0.39 : 0.45);

    // Middle, ring and little finger raised: the thumb and index finger zoom instead of clicking.
    if (
      !this.press &&
      f.extended[1] &&
      f.extended[2] &&
      f.extended[3] &&
      (!this.aimed || f.open || this.spread)
    ) {
      const gap = Math.abs(image[12]! - image[24]!) * aspect;
      this.spread ??= {
        gap,
        palm: Math.max(0.055, Math.hypot((image[0]! - image[27]!) * aspect, image[1]! - image[28]!)),
      };
      const change = (gap - this.spread.gap) / this.spread.palm;
      if (Math.abs(change) > 0.14 && time - this.zoomed > 85) {
        this.send({ type: 'zoom', step: change > 0 ? 1 : -1 });
        this.spread.gap = gap;
        this.zoomed = time;
      }
      this.pointer.reset();
      this.scrollFrom = null;
      this.aimed = false;
      this.hold.reset();
      return status(time - this.zoomed < 600 ? 'Zoom' : 'Paused');
    }
    this.spread = null;
    if (this.reopen && f.pinch > 0.53) this.reopen = false;

    if (!this.press && !this.reopen && this.aimed && time - this.aimedAt < 920) {
      const index = touching(f) && (f.pinch < f.middlePinch + 0.08 || !f.extended[0]) && !f.tucked;
      const middle = !f.fist && f.middlePinch < 0.27 && f.extended[0] && f.pinch > 0.49;
      if (index || middle) {
        this.press = index ? 'click' : 'right';
        this.pressed = time;
        this.loose = 0;
        this.anchor = null;
        this.scrollFrom = null;
        this.hold.reset();
        return status(index ? 'Click' : 'Right click');
      }
    }

    const stopping = f.fist && (f.tucked || this.press !== 'click');
    if (stopping) {
      if (this.dragging) this.send({ type: 'up' });
      this.dragging = false;
      this.press = '';
      this.aimed = false;
      if (this.hold.update('stop', time, 710)) {
        this.setArmed(false, time);
        this.send({ type: 'arm', on: false, why: 'fist' });
      }
      return status('Stopping');
    }

    if (!f.three) this.shown = false;
    if (!this.press && f.three && !this.shown) {
      if (this.hold.update('keyboard', time, 1050)) {
        this.shown = true;
        this.quiet = time + 440;
        this.send({ type: 'keyboard' });
      }
      return status('Keyboard');
    }
    this.hold.reset();

    if (this.press) return status(this.held(f, at, time));

    if (f.open || f.three) {
      this.scrollFrom = null;
      this.aimed = false;
      this.steady = 0;
      return status('Paused');
    }
    if (f.two) {
      this.aimed = false;
      const y = (image[25]! + image[37]!) / 2;
      this.scrollFrom ??= y;
      const moved = this.scrollFrom - y;
      if (Math.abs(moved) > 0.028 && time - this.scrolled > 60) {
        this.send({ type: 'scroll', step: moved > 0 ? 1 : -1 });
        this.scrollFrom = y;
        this.scrolled = time;
      }
      return status('Scroll');
    }
    this.scrollFrom = null;
    if (!pointing) {
      this.steady = 0;
      return status('Paused');
    }
    this.steady++;
    this.aimed = true;
    this.aimedAt = time;
    if (closing && this.pointer.active) return status('Pointer');
    // The hand jumps a little when a click is released. Stay on the target unless the movement is real.
    if (time - this.tapped > 90 || !this.pointer.active) this.pointer.push(at, time);
    return status('Pointer');
  }

  /** While fingers touch: decide between a click, a right click and a drag. */
  private held(f: HandFeatures, at: { x: number; y: number }, time: number): string {
    const click = this.press === 'click';
    const gap = click ? f.pinch : f.middlePinch;
    if (click ? released(f) : gap > 0.435) {
      // A wide opening counts at once. A marginal one must last for a second frame.
      if (++this.loose < 2 && gap < 0.56) return 'Click';
      if (this.dragging) this.send({ type: 'up' });
      else if (time - this.pressed >= 12 && time - this.pressed < 2400) {
        this.send({ type: click ? 'click' : 'right' });
        if (click) this.tapped = time;
      }
      this.aimed = click && !this.dragging;
      this.aimedAt = time;
      this.reopen = click && gap <= 0.53;
      this.press = '';
      this.dragging = false;
      this.quiet = time + 40;
      return 'Released';
    }
    this.loose = 0;
    if (!click) return 'Right click';
    if (time - this.pressed < 280) return 'Click';
    if (!this.anchor) {
      const p = this.pointer.active ? this.pointer.read(time) : at;
      this.anchor = { x: at.x, y: at.y, px: p.x, py: p.y };
    }
    const a = this.anchor;
    if (!this.dragging) {
      if (time - this.pressed < 400 || Math.hypot(at.x - a.x, (at.y - a.y) * 0.6) < 0.022) return 'Click';
      this.dragging = true;
      this.send({ type: 'down' });
    }
    this.pointer.push({ x: a.px + at.x - a.x, y: a.py + at.y - a.y }, time);
    return 'Drag';
  }

  /** Two active hands: either fist stops, spreading both index fingers zooms. */
  private both(hands: readonly ControlHand[], time: number, aspect: number): ControlStatus {
    if (time - this.seen > MISSING) this.reset();
    if (this.press || this.dragging) {
      if (this.dragging) this.send({ type: 'up' });
      this.dragging = false;
      this.press = '';
    }
    this.aimed = false;
    this.pointer.reset();
    this.side = '';
    this.seen = time;
    if (!this.armed) {
      this.hold.reset();
      return { label: 'Two hands', progress: 0 };
    }
    if (hands.some(({ features: f }) => f.fist && (f.tucked || f.pinch > 0.47))) {
      this.pairGap = null;
      if (this.hold.update('stop', time, 720)) {
        this.setArmed(false, time);
        this.send({ type: 'arm', on: false, why: 'fist' });
      }
      return { label: 'Stopping', progress: this.hold.progress };
    }
    this.hold.reset();
    if (!hands.every(({ features: f }) => f.extended[0] || f.pinch < 0.5)) {
      this.pairGap = null;
      return { label: 'Paused', progress: 0 };
    }
    const gap = Math.abs(hands[0]!.image[24]! - hands[1]!.image[24]!) * aspect;
    this.pairGap ??= gap;
    if (Math.abs(gap - this.pairGap) > 0.036 && time - this.zoomed > 85) {
      this.send({ type: 'zoom', step: gap > this.pairGap ? 1 : -1 });
      this.pairGap = gap;
      this.zoomed = time;
    }
    return { label: 'Zoom', progress: 0 };
  }
}
