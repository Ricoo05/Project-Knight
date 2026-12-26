// The element lab: what is open, and how hands and the mouse turn, stretch and open it.

import { Quaternion, Vector3 } from 'three';
import { create } from 'zustand';
import type { HandView } from '../app/knight.ts';
import { Hold } from '../core/gestures.ts';
import { clamp } from '../core/math.ts';
import type { Side } from '../core/tracker.ts';
import type { Stage } from '../render/stage.ts';
import { bySymbol, ELEMENTS, molecule, subshells } from './matter.ts';
import { Model, type Part, type Place, SIZE } from './model.ts';

export type Tint = 'negative' | 'radius' | 'melt' | 'ionization' | null;

interface LabState {
  /** The element that is aimed at or open. */
  z: number;
  place: Place | null;
  trail: Place[];
  frozen: boolean;
  /** Only the model, without text. */
  quiet: boolean;
  tint: Tint;
}

export const useLab = create<LabState>()(() => ({
  z: 79,
  place: null,
  trail: [],
  frozen: false,
  quiet: false,
  tint: null,
}));

const SMALLEST = 0.45;
const LARGEST = 2.6;
const FIST = 650;
/** Moving a pinched hand this far, in metres, turns the model by one radian. */
const TURN = 0.075;

export interface Label {
  text: string;
  x: number;
  y: number;
  strong: boolean;
}

export class Lab {
  readonly model = new Model();
  /** What a held fist is about to do. */
  hold = { label: '', progress: 0 };
  /** The window is too small for the lab. What was open stays open for later. */
  away = false;
  private readonly stage: Stage;
  private readonly turn = new Quaternion();
  private readonly spin = new Vector3();
  private zoom = 1;
  private wanted = 1;
  private depth = 0.56;
  private readonly at = new Vector3(0, -0.004, -0.56);
  private readonly fist = new Hold();
  private spent = false;
  private readonly grabbed: Record<Side, boolean> = { left: false, right: false };
  private grip: { hands: number; a: Vector3; b: Vector3; roll: number; span: number; zoom: number } | null =
    null;
  private aimed: Part | null = null;
  private drag: { x: number; y: number; moved: number } | null = null;
  private readonly tmp = {
    a: new Vector3(),
    b: new Vector3(),
    v: new Vector3(),
    w: new Vector3(),
    q: new Quaternion(),
  };

  constructor(stage: Stage) {
    this.stage = stage;
    stage.guest.add(this.model.group);
  }

  // -- where we are -----------------------------------------------------------------------------------------------

  aim(z: number) {
    if (useLab.getState().z !== z && !useLab.getState().place) useLab.setState({ z });
  }

  /** Opens an element by number, symbol or name. */
  find(what: string) {
    const w = what.trim().toLowerCase();
    return (
      bySymbol.get(what) ??
      ELEMENTS.find((e) => e.name.toLowerCase() === w || e.symbol.toLowerCase() === w || String(e.z) === w) ??
      null
    );
  }

  go(place: Place, remember = true, inward = true) {
    const s = useLab.getState();
    const trail = remember && s.place ? [...s.trail, s.place].slice(-12) : s.trail;
    useLab.setState({ z: place.z, place, trail });
    this.model.show(place, inward);
    this.settle(place.kind === 'orbital');
  }

  open(z: number) {
    useLab.setState({ trail: [] });
    this.go({ z, kind: 'atom', index: 0 }, false);
  }

  /** Goes up by some levels. Returns false when the table is already open. */
  back(levels = 1) {
    const { place, trail } = useLab.getState();
    if (!place) return false;
    const last = trail.at(-levels);
    if (last) {
      useLab.setState({ trail: trail.slice(0, -levels) });
      this.go(last, false, false);
    } else this.table();
    return true;
  }

  table() {
    useLab.setState({ place: null, trail: [], quiet: false });
    this.model.show(null, false);
  }

  /** The next or previous nucleon, or subshell. */
  step(by: number) {
    const { place } = useLab.getState();
    if (!place) return;
    const n = this.count(place);
    if (n > 1) this.go({ ...place, index: (place.index + by + n) % n }, false);
  }

  count({ z, kind }: Place) {
    const e = ELEMENTS[z - 1]!;
    if (kind === 'proton') return e.z;
    if (kind === 'neutron') return e.mass - e.z;
    if (kind === 'orbital') return subshells(e).length;
    return 1;
  }

  press(part: Part) {
    const { place } = useLab.getState();
    if (!place) return;
    if (part.symbol) this.go({ z: bySymbol.get(part.symbol)!.z, kind: 'atom', index: 0 });
    else this.go({ z: place.z, kind: part.kind, index: part.index });
  }

  has(kind: 'molecule', z: number) {
    return kind === 'molecule' && !!molecule(ELEMENTS[z - 1]!.symbol);
  }

  stretch(factor: number) {
    this.wanted = clamp(this.wanted * factor, SMALLEST, LARGEST);
  }

  private settle(upright: boolean) {
    this.turn.setFromAxisAngle(this.tmp.v.set(1, 0, 0), upright ? 0.12 : 0.3);
    this.spin.set(0, 0, 0);
    this.wanted = 1;
    this.zoom = 1;
    this.grip = null;
    this.aimed = null;
  }

  // -- aiming -----------------------------------------------------------------------------------------------------

  /** The part of the model under a point of the window. */
  pick(x: number, y: number, tolerance = 9): Part | null {
    if (!useLab.getState().place) return null;
    const { a: from, b: along, v } = this.tmp;
    this.stage.ray(x, y, from, along);
    const { group } = this.model;
    const slack = (tolerance * this.depth) / this.stage.perMetre(1);
    let best: Part | null = null;
    let nearest = Number.POSITIVE_INFINITY;
    for (const part of this.model.parts) {
      v.copy(part.at).applyMatrix4(group.matrixWorld).sub(from);
      const t = v.dot(along);
      if (t <= 0) continue;
      const off = Math.sqrt(Math.max(0, v.lengthSq() - t * t));
      const r = part.r * group.scale.x;
      if (off > r + slack) continue;
      // Exactly hit things win over near misses.
      const score = t + (off > r ? 0.05 + off : 0);
      if (score < nearest) {
        nearest = score;
        best = part;
      }
    }
    return best;
  }

  highlight(part: Part | null) {
    this.aimed = part;
    this.model.aim(part);
  }

  /** Names to write into the picture. */
  labels(): Label[] {
    const { place } = useLab.getState();
    if (!place) return [];
    const out: Label[] = [];
    const add = (part: Part, text: string, strong: boolean) => {
      const v = this.tmp.v.copy(part.at).applyMatrix4(this.model.group.matrixWorld);
      const p = { x: 0, y: 0 };
      if (this.stage.project(v.x, v.y, v.z, p))
        out.push({
          text,
          x: p.x,
          y: p.y - part.r * this.model.group.scale.x * this.stage.perMetre(-v.z) - 10,
          strong,
        });
    };
    if (place.kind === 'molecule')
      for (const p of this.model.parts) if (p !== this.aimed) add(p, p.symbol!, false);
    if (place.kind === 'proton' || place.kind === 'neutron')
      for (const p of this.model.parts)
        if (p.kind !== 'gluon' && p !== this.aimed) add(p, p.kind === 'up' ? 'u' : 'd', false);
    if (this.aimed) add(this.aimed, this.aimed.label, true);
    return out;
  }

  // -- hands ------------------------------------------------------------------------------------------------------

  /** One camera frame. `pointing` is true while a hand uses the pointer. */
  handle(views: Record<Side, HandView>, time: number, pointing: boolean) {
    let fist = false;
    for (const side of ['left', 'right'] as const) {
      const v = views[side];
      const f = v.live?.seen.features;
      const held = this.grabbed[side];
      this.grabbed[side] =
        !!f && !f.fist && !pointing && !!useLab.getState().place && f.pinch < (held ? 0.5 : 0.31);
      if (f && (f.tucked || (f.fist && f.pinch > 0.47))) fist = true;
    }
    if (!fist || pointing) {
      this.fist.reset();
      this.spent = false;
      this.hold = { label: '', progress: 0 };
      return;
    }
    if (this.spent) return;
    if (this.fist.update('back', time, FIST)) {
      this.spent = true;
      this.hold = { label: '', progress: 0 };
      this.back();
    } else if (useLab.getState().place) this.hold = { label: 'Going back', progress: this.fist.progress };
  }

  private grasp(v: HandView, out: Vector3) {
    const j = v.rig.kin.joints;
    return out.set((j[12]! + j[24]!) / 2, (j[13]! + j[25]!) / 2, (j[14]! + j[26]!) / 2);
  }

  private follow(views: Record<Side, HandView>, dt: number) {
    const { a, b, v, w, q } = this.tmp;
    const held = (['left', 'right'] as const).filter((s) => this.grabbed[s] && views[s].live);
    if (!held.length) {
      this.grip = null;
      return;
    }
    const lead = views[held[0]!];
    this.grasp(lead, a);
    const j = lead.rig.kin.joints;
    const roll = Math.atan2(j[28]! - j[1]!, j[27]! - j[0]!);
    if (held.length === 2) this.grasp(views[held[1]!], b);
    const span = held.length === 2 ? a.distanceTo(b) : 0;
    const g = this.grip;
    if (!g || g.hands !== held.length) {
      this.grip = { hands: held.length, a: a.clone(), b: b.clone(), roll, span, zoom: this.wanted };
      this.spin.set(0, 0, 0);
      return;
    }
    const seconds = dt / 1000;
    if (held.length === 1) {
      const twist = Math.atan2(Math.sin(roll - g.roll), Math.cos(roll - g.roll));
      v.set(-(a.y - g.a.y) / TURN, (a.x - g.a.x) / TURN, twist);
    } else {
      this.wanted = clamp((g.zoom * span) / Math.max(0.03, g.span), SMALLEST, LARGEST);
      v.copy(g.b).sub(g.a).normalize();
      w.copy(b).sub(a).normalize();
      q.setFromUnitVectors(v, w);
      const angle = 2 * Math.acos(clamp(q.w, -1, 1));
      const s = Math.sin(angle / 2);
      v.set(q.x, q.y, q.z).multiplyScalar(s > 1e-5 ? angle / s : 2);
    }
    this.rotate(v);
    // Remember the speed, so that letting go throws it.
    this.spin.lerp(w.copy(v).multiplyScalar(1 / Math.max(0.004, seconds)), 0.25);
    g.a.copy(a);
    g.b.copy(b);
    g.roll = roll;
  }

  private rotate(by: Vector3) {
    const angle = by.length();
    if (angle < 1e-6) return;
    this.turn
      .premultiply(this.tmp.q.setFromAxisAngle(this.tmp.w.copy(by).multiplyScalar(1 / angle), angle))
      .normalize();
  }

  // -- the picture ------------------------------------------------------------------------------------------------

  draw(dt: number, views: Record<Side, HandView>) {
    const { place, frozen, quiet } = useLab.getState();
    const { model, stage } = this;
    if (this.away || (!place && !model.visible)) {
      if (this.away) model.group.visible = false;
      stage.subject = null;
      return;
    }
    const seconds = dt / 1000;
    this.follow(views, dt);
    const busy = !!this.grip || !!this.drag;
    if (!busy) {
      this.rotate(this.tmp.v.copy(this.spin).multiplyScalar(seconds));
      this.spin.multiplyScalar(Math.exp(-dt / 650));
      if (!frozen && !this.aimed && place?.kind !== 'orbital')
        this.rotate(this.tmp.v.set(0, 0.17 * seconds, 0));
    }
    this.zoom += (this.wanted - this.zoom) * (1 - Math.exp(-dt / 55));
    const open = place?.kind === 'nucleus' ? clamp((this.zoom - 1.12) / 0.95) : 0;
    // A nucleus that is pulled gets gaps before it gets bigger.
    const size = place?.kind === 'nucleus' && this.zoom > 1.12 ? 1.12 + (this.zoom - 1.12) * 0.14 : this.zoom;
    this.depth = clamp((stage.perMetre(1) * SIZE) / ((quiet ? 0.4 : 0.31) * stage.height), 0.4, 0.8);
    this.at.z += (-this.depth - this.at.z) * (1 - Math.exp(-dt / 140));
    model.group.position.copy(this.at);
    model.group.quaternion.copy(this.turn);
    model.group.scale.setScalar(size);
    model.frame(dt, open, frozen || !!this.aimed);
    model.group.updateMatrixWorld(true);
    stage.subject = { at: this.at, radius: SIZE * 1.3 * size };
  }

  // -- mouse ------------------------------------------------------------------------------------------------------

  listen(canvas: HTMLElement, active: () => boolean) {
    canvas.addEventListener('pointerdown', (e) => {
      if (!active() || e.button !== 0) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: 0 };
      this.spin.set(0, 0, 0);
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!active()) return;
      const d = this.drag;
      if (!d) {
        const part = this.pick(e.clientX, e.clientY);
        this.highlight(part);
        canvas.style.cursor = part ? 'pointer' : 'grab';
        return;
      }
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.moved += Math.hypot(dx, dy);
      Object.assign(d, { x: e.clientX, y: e.clientY });
      const by = this.tmp.v.set(dy * 0.0075, dx * 0.0075, 0);
      this.spin.copy(by).multiplyScalar(35);
      this.rotate(by);
    });
    const end = (e: PointerEvent) => {
      const d = this.drag;
      this.drag = null;
      if (!d || !active() || d.moved > 5 || e.type === 'pointercancel') return;
      this.spin.set(0, 0, 0);
      const part = this.pick(e.clientX, e.clientY);
      if (part) this.press(part);
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('wheel', (e) => active() && this.stretch(Math.exp(-e.deltaY * 0.0012)), {
      passive: true,
    });
  }
}
