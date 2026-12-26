// The instruments. Everything here is a measurement that was just made: nothing is decoration.
// Drawn on one canvas, once per picture, so that the page itself never has to be laid out again.

import type { HandView, Knight } from '../app/knight.ts';
import { get } from '../app/store.ts';
import { CHAIN_START, FINGER_NAMES } from '../core/hand-model.ts';
import { clamp, lerp } from '../core/math.ts';
import { FLOOR, RULER } from '../render/floor.ts';
import type { ObjectsSeen } from '../workers/messages.ts';
import { FACE_MESH, FACE_OUTLINE } from './face-lines.ts';

export const INK = '#eaf4f8';
export const ICE = '#7fdbff';
export const AMBER = '#ffb84d';
export const RED = '#ff5a4d';

const LABEL = "'B612', sans-serif";
const NUMBER = "'B612 Mono', monospace";
const TITLE = "'Saira', sans-serif";
const TAU = Math.PI * 2;
const BONES = [
  0, 1, 1, 2, 2, 3, 3, 4, 0, 5, 5, 6, 6, 7, 7, 8, 5, 9, 9, 10, 10, 11, 11, 12, 9, 13, 13, 14, 14, 15, 15, 16,
  13, 17, 17, 18, 18, 19, 19, 20, 0, 17,
];
const BODY = [11, 12, 11, 13, 13, 15, 12, 14, 14, 16, 11, 23, 12, 24];

type Point = { x: number; y: number };

interface Target {
  name: string;
  score: number;
  box: [number, number, number, number];
  aim: [number, number, number, number];
  alpha: number;
  seen: number;
}

export class Hud {
  private readonly g: CanvasRenderingContext2D;
  private readonly canvas: HTMLCanvasElement;
  private readonly app: Knight;
  private w = 1;
  private h = 1;
  private k = 1;
  private readonly p: Point = { x: 0, y: 0 };
  private readonly q: Point = { x: 0, y: 0 };
  private readonly smooth = { heading: 0, pitch: 0, head: 0, hold: 0 };
  private readonly shown: Record<
    'left' | 'right',
    { alpha: number; bend: number[]; charge: number; clear: number }
  > = {
    left: { alpha: 0, bend: [0, 0, 0, 0, 0], charge: 0, clear: 1 },
    right: { alpha: 0, bend: [0, 0, 0, 0, 0], charge: 0, clear: 1 },
  };
  private targets: Target[] = [];
  private objects: ObjectsSeen | null = null;
  private readonly trails = new Map<number, { x: number; y: number; time: number }[]>();
  private holdLabel = '';
  /** How often the palm light was used, to stop explaining it. */
  shots = 0;

  constructor(canvas: HTMLCanvasElement, app: Knight) {
    this.canvas = canvas;
    this.app = app;
    this.g = canvas.getContext('2d', { alpha: true })!;
  }

  resize(w: number, h: number, ratio: number) {
    this.w = w;
    this.h = h;
    this.k = clamp(Math.min(h / 940, w / 1500), 0.72, 1.35);
    this.canvas.width = Math.round(w * ratio);
    this.canvas.height = Math.round(h * ratio);
    this.g.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  draw(time: number, dt: number) {
    const { g, app } = this;
    const { mode, compact, camera } = get();
    g.clearRect(0, 0, this.w, this.h);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    if (camera !== 'live') return;
    if (mode === 'vision') this.analysis(time);
    else if (!compact && mode !== 'elements') this.heading(dt);
    if (mode !== 'elements') this.things(time, dt, mode === 'vision');
    if (mode === 'hologram' && !compact) this.ruler();
    if (mode === 'elements') this.names();
    for (const side of ['left', 'right'] as const) {
      const v = app.views[side];
      this.settle(v, dt);
      if (mode === 'elements') continue;
      if (!compact) this.dial(v);
      if (mode !== 'vision' && v.live) {
        this.caliper(v);
        this.lens(v, time);
      }
    }
    this.holding(dt);
    this.cursor();
    g.globalAlpha = 1;
  }

  // -- helpers ---------------------------------------------------------------------------------------------------

  private text(
    s: string,
    x: number,
    y: number,
    size: number,
    alpha: number,
    align: CanvasTextAlign = 'left',
    font = LABEL,
    colour = INK,
    weight = 400,
  ) {
    const { g } = this;
    g.globalAlpha = alpha;
    g.fillStyle = colour;
    g.font = `${weight} ${(size * this.k).toFixed(1)}px ${font}`;
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    g.fillText(s, x, y);
  }

  private arc(
    x: number,
    y: number,
    r: number,
    from: number,
    to: number,
    width: number,
    alpha: number,
    colour = INK,
  ) {
    const { g } = this;
    if (alpha <= 0.004 || Math.abs(to - from) < 1e-3) return;
    g.globalAlpha = alpha;
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.beginPath();
    g.arc(x, y, Math.max(0, r), from, to);
    g.stroke();
  }

  private at(v: HandView, joint: number, out: Point) {
    const j = v.rig.kin.joints;
    return this.app.stage.project(j[joint * 3]!, j[joint * 3 + 1]!, j[joint * 3 + 2]!, out);
  }

  /** Pixels that one metre covers at the depth of a joint. */
  private perMetre(v: HandView, joint = 9) {
    return this.app.stage.perMetre(-v.rig.kin.joints[joint * 3 + 2]!);
  }

  private settle(v: HandView, dt: number) {
    const s = this.shown[v.side];
    const e = 1 - Math.exp(-dt / 70);
    s.alpha = lerp(s.alpha, v.live ? 1 : 0, 1 - Math.exp(-dt / 140));
    s.charge = lerp(s.charge, v.suit.charge, 1 - Math.exp(-dt / 45));
    for (let f = 0; f < 5; f++)
      s.bend[f] = lerp(s.bend[f]!, v.live && v.features ? v.features.curl[f]! : 0, e);
  }

  // -- one instrument for each hand --------------------------------------------------------------------------------

  private dial(v: HandView) {
    const { g, k } = this;
    const s = this.shown[v.side];
    const left = v.side === 'left';
    const d = left ? 1 : -1;
    const r = 76 * k;
    const wide = this.w - (get().mode === 'vision' ? this.app.stage.inset.right : 0);
    const x = left ? 40 * k + r : wide - 40 * k - r;
    const y = this.h - 44 * k - r;
    const lit = (0.3 + 0.7 * s.alpha) * (0.35 + 0.65 * s.clear);
    const start = Math.PI / 2;
    const sweep = Math.PI * 1.5;
    const turn = (f: number) => (left ? start + sweep * f : start - sweep * f);
    const stroke = (
      radius: number,
      from: number,
      to: number,
      width: number,
      alpha: number,
      colour?: string,
    ) => {
      const a = turn(from);
      const b = turn(to);
      this.arc(x, y, radius, Math.min(a, b), Math.max(a, b), width, alpha, colour);
    };

    // Fingers from the little one outside to the thumb inside. A full arc is a straight finger.
    for (let f = 0; f < 5; f++) {
      const radius = r - (4 - f) * 9.5 * k;
      stroke(radius, 0, 1, 3 * k, 0.13 * lit);
      const straight = clamp(1 - s.bend[f]!);
      if (s.alpha > 0.02) stroke(radius, 0, Math.max(0.012, straight), 3 * k, 0.92 * s.alpha);
      this.text(
        FINGER_NAMES[f]![0]!,
        x + d * 7 * k,
        y + radius + 3.4 * k,
        9,
        0.55 * lit,
        left ? 'left' : 'right',
      );
    }
    // Charge of the palm light.
    this.arc(x, y, r + 9 * k, 0, TAU, 1, 0.1 * lit);
    if (s.charge > 0.01) stroke(r + 9 * k, 0, s.charge, 2 * k, 0.95 * s.alpha, ICE);

    // How the palm is turned: a level that rolls with the hand and shifts as it tilts.
    if (s.alpha > 0.02) {
      const f = v.rig.kin.frames;
      const roll = Math.atan2(-f[1]!, f[4]!);
      const tilt = clamp(Math.asin(clamp(f[7]!, -1, 1)) / 1.2, -1, 1);
      const inner = 21 * k;
      g.save();
      g.translate(x, y);
      g.rotate(roll);
      g.globalAlpha = 0.85 * s.alpha;
      g.strokeStyle = INK;
      g.lineWidth = 1.5 * k;
      g.beginPath();
      const o = tilt * inner * 0.8;
      const half = Math.sqrt(Math.max(0, inner * inner - o * o));
      g.moveTo(-half, o);
      g.lineTo(-4 * k, o);
      g.moveTo(4 * k, o);
      g.lineTo(half, o);
      g.moveTo(0, -inner - 1 * k);
      g.lineTo(0, -inner + 5 * k);
      g.stroke();
      g.restore();
      this.arc(x, y, inner, 0, TAU, 1, 0.2 * s.alpha);
    }

    const tx = x + d * (r + 26 * k);
    const align: CanvasTextAlign = left ? 'left' : 'right';
    const top = y - 38 * k;
    // Step back while an arm passes behind the text.
    s.clear = lerp(
      s.clear,
      this.covered(Math.min(tx, tx + d * 150 * k), y - 60 * k, 150 * k, 130 * k) ? 0 : 1,
      0.12,
    );
    if (s.clear < 0.02) return;
    this.text(left ? 'Left hand' : 'Right hand', tx, top, 12, 0.62 * lit * s.clear, align);
    this.text(
      v.live ? (v.sign ?? '') : 'Not in view',
      tx,
      top + 27 * k,
      25,
      (v.live ? 1 : 0.4) * s.clear,
      align,
      TITLE,
      INK,
      500,
    );
    if (s.alpha > 0.02 && v.features) {
      const rows: [string, string][] = [
        ['Distance', `${Math.round(v.distance * 100)} cm`],
        ['Pinch gap', `${(v.pinch * 100).toFixed(1)} cm`],
        ['Certainty', `${Math.round((v.live?.seen.score ?? 0) * 100)} %`],
      ];
      rows.forEach(([name, value], i) => {
        const row = top + (50 + i * 18) * k;
        this.text(name, tx, row, 11.5, 0.6 * s.alpha * s.clear, align);
        this.text(
          value,
          tx + d * 142 * k,
          row,
          12,
          0.96 * s.alpha * s.clear,
          left ? 'right' : 'left',
          NUMBER,
        );
      });
    }
  }

  /** Whether armour is drawn behind an area of the window. */
  private covered(x: number, y: number, w: number, h: number) {
    const { stage, views } = this.app;
    if (stage.view === 'vision') return false;
    for (const side of ['left', 'right'] as const) {
      const v = views[side];
      if (v.fade < 0.1) continue;
      const { joints } = v.rig.kin;
      const { arm } = v.rig;
      const margin = 0.045 * this.perMetre(v, 0);
      for (let i = 0; i < 11; i++) {
        // Six points along the forearm, five on the hand.
        const o = i < 6 ? 0 : [4, 8, 12, 16, 20][i - 6]! * 3;
        const t = i < 6 ? i * 0.045 : 0;
        if (
          !stage.project(
            joints[o]! + arm[0]! * t,
            joints[o + 1]! + arm[1]! * t,
            joints[o + 2]! + arm[2]! * t,
            this.p,
          )
        )
          continue;
        if (
          this.p.x > x - margin &&
          this.p.x < x + w + margin &&
          this.p.y > y - margin &&
          this.p.y < y + h + margin
        )
          return true;
      }
    }
    return false;
  }

  /** Distances from the camera, written on the floor of the hologram view. */
  private ruler() {
    const { stage } = this.app;
    const a = stage.floor.alpha.value;
    if (a < 0.02) return;
    for (const z of RULER) {
      if (!stage.project(0, FLOOR, -z, this.p) || this.p.y > this.h - 12) continue;
      this.text(
        `${Math.round(z * 100)} cm`,
        this.p.x,
        this.p.y - 5 * this.k,
        11,
        a * clamp(1.25 - z) * 0.62,
        'center',
        NUMBER,
      );
    }
  }

  /** Names of the parts in the element lab. */
  private names() {
    const { g, k } = this;
    for (const { text, x, y, strong } of this.app.lab.labels()) {
      g.globalAlpha = strong ? 1 : 0.8;
      g.font = `${strong ? 15 * k : 14 * k}px ${LABEL}`;
      g.textAlign = 'center';
      g.lineWidth = 4;
      g.strokeStyle = 'rgb(4 6 9 / 0.8)';
      g.strokeText(text, x, y);
      g.fillStyle = INK;
      g.fillText(text, x, y);
    }
  }

  // -- on the hands ------------------------------------------------------------------------------------------------

  /** The gap between thumb and index finger, drawn like a dimension in a workshop drawing. */
  private caliper(v: HandView) {
    const f = v.features;
    if (!f || f.fist || f.curl[1]! > 0.8) return;
    const show = clamp((0.085 - v.pinch) / 0.025) * v.fade * v.suit.assembly;
    if (show < 0.02 || v.facing < -0.6) return;
    const { g, k, p, q } = this;
    if (!this.at(v, 4, p) || !this.at(v, 8, q)) return;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const n = Math.hypot(dx, dy) || 1;
    // Always on the far side of the wrist.
    const wrist = { x: 0, y: 0 };
    this.at(v, 0, wrist);
    let nx = -dy / n;
    let ny = dx / n;
    if ((wrist.x - (p.x + q.x) / 2) * nx + (wrist.y - (p.y + q.y) / 2) * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const o = 26 * k + this.perMetre(v, 8) * 0.012;
    g.globalAlpha = 0.9 * show;
    g.strokeStyle = INK;
    g.lineWidth = 1.2 * k;
    g.beginPath();
    for (const e of [p, q]) {
      g.moveTo(e.x + nx * (o - 12 * k), e.y + ny * (o - 12 * k));
      g.lineTo(e.x + nx * (o + 5 * k), e.y + ny * (o + 5 * k));
    }
    g.moveTo(p.x + nx * o, p.y + ny * o);
    g.lineTo(q.x + nx * o, q.y + ny * o);
    g.stroke();
    const side = nx >= 0 ? 'left' : 'right';
    this.text(
      `${(v.pinch * 100).toFixed(1)} cm`,
      (p.x + q.x) / 2 + nx * (o + 14 * k),
      (p.y + q.y) / 2 + ny * (o + 14 * k) + 4 * k,
      12.5,
      show,
      side,
      NUMBER,
    );
  }

  /** Charge of the palm light, on the light itself. */
  private lens(v: HandView, time: number) {
    const c = this.shown[v.side].charge;
    if (c < 0.03 || v.facing < 0.5) return;
    const { k, p } = this;
    const { lens } = v.rig;
    if (!this.app.stage.project(lens[0]!, lens[1]!, lens[2]!, p)) return;
    const r = this.perMetre(v) * 0.031;
    const full = v.suit.charge === 1;
    this.arc(p.x, p.y, r, 0, TAU, 1, 0.25 * c);
    this.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + TAU * c, 2 * k, 0.95, ICE);
    if (full) {
      const open = 4 * k + 2 * k * Math.sin(time / 90);
      for (let i = 0; i < 4; i++) {
        const a = i * (TAU / 4) + TAU / 8;
        this.arc(p.x, p.y, r + open, a - 0.16, a + 0.16, 2 * k, 0.95, ICE);
      }
      if (this.shots < 3) this.text('Push your palm forward', p.x, p.y + r + 26 * k, 13, 0.95, 'center');
    }
  }

  /** Says what a held pose is about to do, next to the hand that holds it. */
  private holding(dt: number) {
    const { hold, views } = this.app;
    const s = this.smooth;
    if (hold.progress > 0.12) this.holdLabel = hold.label;
    s.hold = lerp(s.hold, hold.progress > 0.12 ? 1 : 0, 1 - Math.exp(-dt / 60));
    if (s.hold < 0.03) return;
    const v = views.right.live ? views.right : views.left;
    const { k, p } = this;
    if (!this.at(v, 9, p)) return;
    const above = { x: 0, y: 0 };
    this.at(v, 12, above);
    const y = Math.max(120 * k, Math.min(p.y, above.y) - 54 * k);
    const x = clamp(p.x, 150 * k, this.w - 150 * k);
    const colour = this.holdLabel === 'Taking control' ? RED : INK;
    this.arc(x, y, 17 * k, 0, TAU, 2, 0.2 * s.hold);
    this.arc(x, y, 17 * k, -Math.PI / 2, -Math.PI / 2 + TAU * hold.progress, 3 * k, s.hold, colour);
    this.text(this.holdLabel, x, y - 28 * k, 15, s.hold, 'center', LABEL);
  }

  /** The pointer of a hand that uses the page. */
  private cursor() {
    const { state } = this.app.air;
    if (!state.visible) return;
    const { k, g } = this;
    const x = state.x * this.w;
    const y = state.y * this.h;
    const r = (state.pressed ? 8 : state.target ? 16 : 12) * k;
    this.arc(
      x,
      y,
      r,
      0,
      TAU,
      state.target ? 2.5 * k : 1.5 * k,
      state.dwell ? 0.35 : 0.95,
      state.target ? ICE : INK,
    );
    if (state.dwell) this.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * state.dwell, 3 * k, 1, ICE);
    g.globalAlpha = 0.95;
    g.fillStyle = INK;
    g.beginPath();
    g.arc(x, y, 2.4 * k, 0, TAU);
    g.fill();
  }

  // -- the head and the room ---------------------------------------------------------------------------------------

  /** Where the head points, on a tape as in an aircraft. */
  private heading(dt: number) {
    const head = this.app.vision.face?.head;
    const s = this.smooth;
    s.head = lerp(s.head, head ? 1 : 0, 1 - Math.exp(-dt / 250));
    if (head) s.heading = lerp(s.heading, head.yaw, 1 - Math.exp(-dt / 80));
    if (s.head < 0.03) return;
    const { g, k } = this;
    const x = this.w / 2;
    const y = 92 * k;
    const half = 132 * k;
    const step = 6.4 * k;
    g.strokeStyle = INK;
    g.lineWidth = 1;
    const from = Math.ceil((s.heading - half / step) / 5) * 5;
    for (let a = from; a <= s.heading + half / step; a += 5) {
      const px = x + (a - s.heading) * step;
      const fade = (1 - Math.abs(px - x) / half) ** 0.8 * s.head;
      const major = a % 15 === 0;
      g.globalAlpha = 0.6 * fade;
      g.beginPath();
      g.moveTo(px, y);
      g.lineTo(px, y + (major ? 9 : 5) * k);
      g.stroke();
      if (major) this.text(`${Math.abs(a)}`, px, y + 23 * k, 10, 0.55 * fade, 'center', NUMBER);
    }
    g.globalAlpha = 0.9 * s.head;
    g.fillStyle = INK;
    g.beginPath();
    g.moveTo(x, y - 3 * k);
    g.lineTo(x - 4 * k, y - 10 * k);
    g.lineTo(x + 4 * k, y - 10 * k);
    g.fill();
  }

  /** Things the camera recognises, in the colour kept for targets. */
  private things(time: number, dt: number, detailed: boolean) {
    const { vision, stage } = this.app;
    const { settings } = get();
    if (vision.objects && vision.objects !== this.objects && settings.objects) {
      this.objects = vision.objects;
      for (const o of vision.objects.items) {
        const box: Target['box'] = [o.x, o.y, o.w, o.h];
        const old = this.targets.find(
          (t) => t.name === o.name && Math.hypot(t.aim[0] - o.x, t.aim[1] - o.y) < 0.3 && t.seen !== time,
        );
        if (old) Object.assign(old, { aim: box, score: o.score, seen: time });
        else
          this.targets.push({ name: o.name, score: o.score, box: [...box], aim: box, alpha: 0, seen: time });
      }
    }
    const { g, k, p, q } = this;
    this.targets = this.targets.filter((t) => t.alpha > 0.01 || time - t.seen < 100);
    for (const t of this.targets) {
      const live = settings.objects && time - t.seen < 2300;
      t.alpha = lerp(t.alpha, live ? 1 : 0, 1 - Math.exp(-dt / 180));
      const e = 1 - Math.exp(-dt / 160);
      for (let i = 0; i < 4; i++) t.box[i] = lerp(t.box[i]!, t.aim[i]!, e);
      if (get().mode === 'hologram') continue;
      stage.fromImage(t.box[0], t.box[1], p);
      stage.fromImage(t.box[0] + t.box[2], t.box[1] + t.box[3], q);
      const c = Math.min(16 * k, (q.x - p.x) / 4, (q.y - p.y) / 4);
      g.globalAlpha = (detailed ? 1 : 0.75) * t.alpha;
      g.strokeStyle = AMBER;
      g.lineWidth = 1.5 * k;
      g.beginPath();
      for (const [cx, cy, sx, sy] of [
        [p.x, p.y, 1, 1],
        [q.x, p.y, -1, 1],
        [p.x, q.y, 1, -1],
        [q.x, q.y, -1, -1],
      ] as const) {
        g.moveTo(cx + sx * c, cy);
        g.lineTo(cx, cy);
        g.lineTo(cx, cy + sy * c);
      }
      g.stroke();
      const y = Math.max(20 * k, p.y - 9 * k);
      this.text(t.name[0]!.toUpperCase() + t.name.slice(1), p.x, y, 13, t.alpha, 'left');
      this.text(`${Math.round(t.score * 100)} %`, q.x, y, 12, 0.7 * t.alpha, 'right', NUMBER);
    }
  }

  // -- the vision view: every stage of the pipeline on top of the picture it worked on ------------------------------

  private analysis(time: number) {
    const { app } = this;
    const { stage } = get();
    const on = (id: string) => stage === null || stage === id;
    if (on('context')) this.context(stage === 'context');
    for (const side of ['left', 'right'] as const) {
      const v = app.views[side];
      if (!v.live) continue;
      if (on('track')) this.trail(v, time, stage === 'track');
      if (on('rebuild') || stage === 'predict')
        this.skeleton(v, stage === 'rebuild', stage === 'predict' ? 0.4 : 1);
      if (stage === 'detect') this.raw(v);
      if (on('detect') || on('track')) this.frame(v, time, stage);
      if (stage === 'predict') this.ahead(v);
    }
    for (const id of this.trails.keys()) if (!app.vision.hands.has(id)) this.trails.delete(id);
  }

  private frame(v: HandView, time: number, stage: string | null) {
    const { image, id, score } = v.live!.seen;
    const { g, k, p, q } = this;
    let x0 = 1;
    let y0 = 1;
    let x1 = 0;
    let y1 = 0;
    for (let i = 0; i < 21; i++) {
      x0 = Math.min(x0, image[i * 3]!);
      x1 = Math.max(x1, image[i * 3]!);
      y0 = Math.min(y0, image[i * 3 + 1]!);
      y1 = Math.max(y1, image[i * 3 + 1]!);
    }
    this.app.stage.fromImage(x0, y0, p);
    this.app.stage.fromImage(x1, y1, q);
    const o = 22 * k;
    const c = 14 * k;
    g.globalAlpha = 0.85;
    g.strokeStyle = INK;
    g.lineWidth = 1.2 * k;
    g.beginPath();
    for (const [cx, cy, sx, sy] of [
      [p.x - o, p.y - o, 1, 1],
      [q.x + o, p.y - o, -1, 1],
      [p.x - o, q.y + o, 1, -1],
      [q.x + o, q.y + o, -1, -1],
    ] as const) {
      g.moveTo(cx + sx * c, cy);
      g.lineTo(cx, cy);
      g.lineTo(cx, cy + sy * c);
    }
    g.stroke();
    const y = Math.max(96 * k, p.y - o - 10 * k);
    this.text(v.side === 'left' ? 'Left' : 'Right', p.x - o, y, 14, 1, 'left', LABEL, INK, 700);
    const extra =
      stage === 'track'
        ? `no. ${id}, ${((time - v.live!.since) / 1000).toFixed(1)} s`
        : `${Math.round(score * 100)} %`;
    this.text(extra, q.x + o, y, 12, 0.85, 'right', NUMBER);
  }

  /** The points exactly as the network returned them. */
  private raw(v: HandView) {
    const { g, k, p } = this;
    const { image } = v.live!.seen;
    g.globalAlpha = 1;
    g.strokeStyle = ICE;
    g.lineWidth = 1.4 * k;
    g.beginPath();
    for (let i = 0; i < 21; i++) {
      this.app.stage.fromImage(image[i * 3]!, image[i * 3 + 1]!, p);
      g.moveTo(p.x - 4 * k, p.y);
      g.lineTo(p.x + 4 * k, p.y);
      g.moveTo(p.x, p.y - 4 * k);
      g.lineTo(p.x, p.y + 4 * k);
    }
    g.stroke();
    for (let i = 0; i < 21; i++) {
      this.app.stage.fromImage(image[i * 3]!, image[i * 3 + 1]!, p);
      this.text(String(i), p.x + 6 * k, p.y - 5 * k, 9.5, 0.7, 'left', NUMBER);
    }
  }

  /** The fitted hand: bones of fixed length, joints that only bend the way joints do. */
  private skeleton(v: HandView, angles: boolean, alpha: number) {
    const { g, k, p, q } = this;
    g.globalAlpha = 0.9 * alpha;
    g.strokeStyle = INK;
    g.lineWidth = 2 * k;
    g.beginPath();
    for (let i = 0; i < BONES.length; i += 2) {
      this.at(v, BONES[i]!, p);
      this.at(v, BONES[i + 1]!, q);
      g.moveTo(p.x, p.y);
      g.lineTo(q.x, q.y);
    }
    g.stroke();
    const j = v.rig.kin.joints;
    const mid = j[29]!;
    g.fillStyle = ICE;
    for (let i = 0; i < 21; i++) {
      this.at(v, i, p);
      // Nearer joints are larger.
      const r = clamp(3.6 + (j[i * 3 + 2]! - mid) * 32, 1.8, 6.5) * k;
      g.globalAlpha = alpha;
      g.beginPath();
      g.arc(p.x, p.y, r, 0, TAU);
      g.fill();
    }
    if (!angles || !v.live) return;
    const a = v.live.seen.pose.angles;
    for (let f = 0; f < 5; f++) {
      const c = CHAIN_START[f]!;
      const first = f === 0 ? 3 : 5 + (f - 1) * 4 + 1;
      for (let s = f === 0 ? 1 : 0; s < 3; s++) {
        this.at(v, c + s, p);
        const degrees = Math.round((a[first + s - (f === 0 ? 1 : 0)]! * 180) / Math.PI);
        // Next to the bone, not on it.
        this.at(v, c + s + 1, q);
        const n = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        const x = p.x + ((q.y - p.y) / n) * 17 * k;
        const y = p.y - ((q.x - p.x) / n) * 17 * k + 4 * k;
        g.globalAlpha = 1;
        g.strokeStyle = 'rgb(4 6 9 / 0.75)';
        g.lineWidth = 3.5 * k;
        g.font = `${(11 * k).toFixed(1)}px ${NUMBER}`;
        g.textAlign = 'center';
        g.strokeText(`${degrees}°`, x, y);
        this.text(`${degrees}°`, x, y, 11, 1, 'center', NUMBER);
      }
    }
  }

  private trail(v: HandView, time: number, strong: boolean) {
    const { g, p } = this;
    const { id, time: seen } = v.live!;
    let t = this.trails.get(id);
    if (!t) {
      t = [];
      this.trails.set(id, t);
    }
    if (t.at(-1)?.time !== seen) {
      const { image } = v.live!.seen;
      this.app.stage.fromImage(image[24]!, image[25]!, p);
      t.push({ x: p.x, y: p.y, time: seen });
    }
    while (t.length && time - t[0]!.time > (strong ? 1500 : 600)) t.shift();
    g.strokeStyle = ICE;
    g.lineWidth = (strong ? 2.5 : 1.5) * this.k;
    for (let i = 1; i < t.length; i++) {
      g.globalAlpha = (strong ? 0.95 : 0.5) * (i / t.length);
      g.beginPath();
      g.moveTo(t[i - 1]!.x, t[i - 1]!.y);
      g.lineTo(t[i]!.x, t[i]!.y);
      g.stroke();
    }
  }

  /** Where the hand will be over the next tenth of a second. */
  private ahead(v: HandView) {
    const { g, k, p } = this;
    const { estimate, time } = v.live!;
    g.fillStyle = ICE;
    for (let ms = 0; ms <= 100; ms += 20) {
      const pose = estimate.read(time + ms);
      const [x, y, z] = [pose.position[0]!, pose.position[1]!, pose.position[2]!];
      this.app.stage.project(x, y, z, p);
      g.globalAlpha = 1 - ms / 130;
      g.beginPath();
      g.arc(p.x, p.y, (6 - ms / 25) * k, 0, TAU);
      g.fill();
      if (ms === 100) this.text('+100 ms', p.x + 10 * k, p.y + 4 * k, 11, 0.9, 'left', NUMBER);
    }
    estimate.read(time);
  }

  private context(detailed: boolean) {
    const { vision, stage } = this.app;
    const { g, k, p, q } = this;
    const lines = (
      points: Float32Array,
      stride: number,
      pairs: readonly number[],
      alpha: number,
      width: number,
      colour = INK,
      sure = 0,
    ) => {
      g.globalAlpha = alpha;
      g.strokeStyle = colour;
      g.lineWidth = width;
      g.beginPath();
      for (let i = 0; i < pairs.length; i += 2) {
        const a = pairs[i]! * stride;
        const b = pairs[i + 1]! * stride;
        if (sure && (points[a + 3]! < sure || points[b + 3]! < sure)) continue;
        stage.fromImage(points[a]!, points[a + 1]!, p);
        stage.fromImage(points[b]!, points[b + 1]!, q);
        g.moveTo(p.x, p.y);
        g.lineTo(q.x, q.y);
      }
      g.stroke();
    };
    const body = vision.body?.points;
    if (body) {
      lines(body, 4, BODY, 0.55, 1.5 * k, INK, 0.5);
      g.fillStyle = INK;
      for (const i of [11, 12, 13, 14]) {
        if (body[i * 4 + 3]! < 0.5) continue;
        stage.fromImage(body[i * 4]!, body[i * 4 + 1]!, p);
        g.globalAlpha = 0.8;
        g.beginPath();
        g.arc(p.x, p.y, 4 * k, 0, TAU);
        g.fill();
      }
    }
    const { points, head } = vision.face ?? {};
    if (points && head) {
      if (detailed) lines(points, 3, FACE_MESH, 0.16, 1);
      lines(points, 3, FACE_OUTLINE, 0.75, 1.2 * k);
      stage.fromImage(points[10 * 3]!, points[10 * 3 + 1]!, p);
      const turn =
        Math.abs(head.yaw) < 4
          ? 'Facing you'
          : `${Math.round(Math.abs(head.yaw))}° ${head.yaw > 0 ? 'right' : 'left'}`;
      this.text(
        `Head ${Math.round(Math.hypot(head.x, head.y, head.z) * 100)} cm, ${turn.toLowerCase()}`,
        p.x,
        Math.max(130 * k, p.y - 22 * k),
        12,
        0.9,
        'center',
      );
    }
  }
}
