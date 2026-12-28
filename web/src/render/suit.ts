// What one gauntlet does over time: it assembles, charges its palm light and fires. No drawing here.

import { clamp } from '../core/math.ts';

export interface SuitInput {
  /** Whether the hand is seen, and whether the armour is switched on. */
  present: boolean;
  worn: boolean;
  open: boolean;
  /** Cosine between the palm and the direction to the camera. 1 when the palm faces the viewer. */
  facing: number;
  /** Metres per second towards the camera. */
  approach: number;
  /** 0 straight to 1 folded, mean of the four fingers. */
  curl: number;
}

export type SuitEvent = 'assemble' | 'complete' | 'release' | 'charged' | 'fire';
export type BodyEvent = 'dress' | 'seal' | 'undress';

const FULL_CHARGE = 520;
const DRAIN = 260;
const THRUST = 0.5;
const PAUSE = 700;
/** A hand that comes back within this time never took its armour off. */
const MEMORY = 8000;

export class Suit {
  assembly = 0;
  /** 0 to 1. */
  charge = 0;
  /** 1 right after a shot, then fading. */
  recoil = 0;
  /** Seconds since the last shot. */
  shot = 99;
  private gone = Number.POSITIVE_INFINITY;
  private calm = 0;
  private wasCharged = false;
  private request = false;
  private first = true;

  /** Fires as soon as the hand is up, whatever it does. For the voice command. */
  fire() {
    this.request = true;
  }

  /** Puts the armour on from the beginning, with the whole show. For "suit up". */
  again() {
    this.assembly = 0;
    this.charge = 0;
    this.first = true;
  }

  get complete() {
    return this.assembly >= 1;
  }

  /** Light of the lens. */
  get power() {
    return 0.1 + this.charge * 0.75 + this.recoil * 2.6;
  }

  update(input: SuitInput, dt: number, emit: (event: SuitEvent) => void) {
    this.shot += dt / 1000;
    this.recoil *= Math.exp(-dt / 170);
    if (!input.present) {
      this.gone += dt;
      this.charge = Math.max(0, this.charge - dt / DRAIN);
      if (this.gone > MEMORY) this.assembly = 0;
      return;
    }
    this.gone = 0;
    const before = this.assembly;
    if (input.worn) {
      if (before === 0) emit('assemble');
      // The first time deserves a show. After that it should be there quickly.
      this.assembly = Math.min(1, before + dt / (this.first ? 1900 : 950));
      if (before < 1 && this.assembly === 1) {
        this.first = false;
        emit('complete');
      }
    } else if (before > 0) {
      if (before === 1) emit('release');
      this.assembly = Math.max(0, before - dt / 800);
    }

    const aiming = this.complete && input.open && input.facing > 0.72;
    this.calm = Math.max(0, this.calm - dt);
    this.charge = clamp(this.charge + (aiming && this.calm === 0 ? dt / FULL_CHARGE : -dt / DRAIN));
    if (this.charge === 1 && !this.wasCharged) emit('charged');
    this.wasCharged = this.charge === 1;
    const thrust = aiming && this.charge > 0.8 && input.approach > THRUST;
    if (this.complete && (thrust || this.request)) {
      this.request = false;
      this.charge = 0;
      this.recoil = 1;
      this.shot = 0;
      this.calm = PAUSE;
      emit('fire');
    }
  }
}

/** How long the whole suit takes to close, and to open, in milliseconds. */
const CLOSING = 4200;
const OPENING = 1500;
/** The gauntlets start first. */
const LEAD = 450;

/** The suit on the body over time: arms, chest, legs, helmet, and light in the visor at the end. */
export class BodySuit {
  assembly = 0;
  /** Milliseconds since the visor shut. */
  private shut = 0;
  private wait = 0;

  /** From the beginning. For "suit up". */
  again() {
    this.assembly = 0;
    this.shut = 0;
    this.wait = LEAD;
  }

  get complete() {
    return this.assembly >= 1;
  }

  /** The chest lights up when its plates are there. */
  get power() {
    return clamp((this.assembly - 0.6) / 0.08);
  }

  /** The visor flickers once, then shines. */
  get eyes() {
    const t = this.shut;
    if (t < 140) return 0;
    if (t < 200) return 0.8;
    if (t < 290) return 0.12;
    return clamp((t - 290) / 260);
  }

  update(worn: boolean, present: boolean, dt: number, emit: (event: BodyEvent) => void) {
    const before = this.assembly;
    if (!worn) {
      this.shut = 0;
      if (before === 0) return;
      if (before === 1) emit('undress');
      this.assembly = Math.max(0, before - dt / OPENING);
      return;
    }
    if (this.complete) {
      this.shut += dt;
      return;
    }
    // Nobody there: the suit waits, it does not close around nothing.
    if (!present) return;
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    if (before === 0) emit('dress');
    this.assembly = Math.min(1, before + dt / CLOSING);
    if (this.complete) emit('seal');
  }
}
