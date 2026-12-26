// Marks on what the camera sees: hands, things and every step of the vision pipeline. Each one is a measurement
// that was just made. They stay on the thing they belong to and do not bend with the visor.

import type { HandView, Knight } from '../app/knight.ts';
import { get, showing } from '../app/store.ts';
import { CHAIN_START } from '../core/hand-model.ts';
import { clamp, lerp } from '../core/math.ts';
import { FLOOR, RULER } from '../render/floor.ts';
import type { ObjectsSeen } from '../workers/messages.ts';
import { FACE_MESH, FACE_OUTLINE } from './face-lines.ts';
import { AMBER, BLUE, type Colour, NIGHT, PALE, type Pen, RED, WHITE } from './pen.ts';

const TAU = Math.PI * 2;
const BONES = [
  0, 1, 1, 2, 2, 3, 3, 4, 0, 5, 5, 6, 6, 7, 7, 8, 5, 9, 9, 10, 10, 11, 11, 12, 9, 13, 13, 14, 14, 15, 15, 16,
  13, 17, 17, 18, 18, 19, 19, 20, 0, 17,
];
const BODY = [11, 12, 11, 13, 13, 15, 12, 14, 14, 16, 11, 23, 12, 24];

type Point = { x: number; y: number };

export interface Target {
  name: string;
  score: number;
  box: [number, number, number, number];
  aim: [number, number, number, number];
  alpha: number;
  seen: number;
}

export class Sight {
  /** Things the camera recognises right now. */
  targets: Target[] = [];
  /** How often the palm light was used, to stop explaining it. */
  shots = 0;
  readonly charge = { left: 0, right: 0 };
  k = 1;
  /** The opening of the visor. Marks on the hands fade when they leave it. */
  open: { x0: number; y0: number; x1: number; y1: number } | null = null;

  private readonly app: Knight;
  private readonly pen: Pen;
  private readonly p: Point = { x: 0, y: 0 };
  private readonly q: Point = { x: 0, y: 0 };
  private objects: ObjectsSeen | null = null;
  private readonly trails = new Map<number, { x: number; y: number; time: number }[]>();
  private held = 0;
  private holdLabel = '';

  constructor(app: Knight, pen: Pen) {
    this.app = app;
    this.pen = pen;
  }

  draw(time: number, dt: number) {
    const { app, pen } = this;
    const { compact, camera } = get();
    const mode = showing();
    pen.bent = 0;
    pen.depth = 0;
    pen.drawn = 1;
    pen.alpha = 1;
    pen.glow = 0.55;
    if (camera !== 'live') {
      this.targets = [];
      return;
    }
    if (mode === 'vision') this.analysis(time);
    if (mode !== 'elements') this.things(time, dt, mode === 'vision');
    if (mode === 'hologram' && !compact) this.ruler();
    if (mode === 'elements') this.names();
    for (const side of ['left', 'right'] as const) {
      const v = app.views[side];
      this.charge[side] = lerp(this.charge[side], v.suit.charge, 1 - Math.exp(-dt / 45));
      if (mode === 'elements' || mode === 'vision' || !v.live) continue;
      this.caliper(v);
      this.lens(v, time);
    }
    this.holding(dt);
    this.cursor(time);
  }

  // -- helpers ---------------------------------------------------------------------------------------------------

  private at(v: HandView, joint: number, out: Point) {
    const j = v.rig.kin.joints;
    return this.app.stage.project(j[joint * 3]!, j[joint * 3 + 1]!, j[joint * 3 + 2]!, out);
  }

  /** 1 inside the opening of the visor, 0 behind its frame. */
  private free(x: number, y: number) {
    const { open: o, k } = this;
    if (!o) return 1;
    return clamp(Math.min(x - o.x0, o.x1 - x, y - o.y0, o.y1 - y) / (26 * k) + 1);
  }

  /** Pixels that one metre covers at the depth of a joint. */
  private perMetre(v: HandView, joint = 9) {
    return this.app.stage.perMetre(-v.rig.kin.joints[joint * 3 + 2]!);
  }

  /** Four corners around an area. */
  private corners(x0: number, y0: number, x1: number, y1: number, c: number, colour: Colour, alpha: number) {
    const { pen, k } = this;
    for (const [x, y, sx, sy] of [
      [x0, y0, 1, 1],
      [x1, y0, -1, 1],
      [x0, y1, 1, -1],
      [x1, y1, -1, -1],
    ] as const) {
      pen.line(x - sx * 0.8 * k, y, x + sx * c, y, 1.6 * k, colour, alpha);
      pen.line(x, y, x, y + sy * c, 1.6 * k, colour, alpha);
    }
  }

  /** Text that has to stay readable on any picture. */
  private label(
    s: string,
    x: number,
    y: number,
    size: number,
    alpha: number,
    align: 'left' | 'center' | 'right' = 'left',
    colour: Colour = WHITE,
  ) {
    const { pen } = this;
    const w = pen.measure(s, size);
    const left = align === 'left' ? x : align === 'right' ? x - w : x - w / 2;
    const e = size * 0.34;
    pen.pane(
      left - e,
      y - size,
      left + w + e,
      y - size,
      left + w + e,
      y + e,
      left - e,
      y + e,
      NIGHT,
      0.62 * alpha,
    );
    pen.text(s, left, y, size, colour, alpha);
  }

  /** Distances from the camera, written on the floor of the hologram view. */
  private ruler() {
    const { stage } = this.app;
    const a = stage.floor.alpha.value;
    if (a < 0.02) return;
    for (const z of RULER) {
      if (!stage.project(0, FLOOR, -z, this.p) || this.p.y > this.pen.height - 90 * this.k) continue;
      const s = `${Math.round(z * 100)} cm`;
      this.pen.text(
        s,
        this.p.x,
        this.p.y - 5 * this.k,
        12 * this.k,
        PALE,
        a * clamp(1.25 - z) * 0.7,
        'center',
      );
    }
  }

  /** Names of the parts in the element lab. */
  private names() {
    for (const { text, x, y, strong } of this.app.lab.labels())
      this.label(text, x, y, (strong ? 16 : 14) * this.k, strong ? 1 : 0.85, 'center');
  }

  // -- on the hands ------------------------------------------------------------------------------------------------

  /** The gap between thumb and index finger, drawn like a dimension in a workshop drawing. */
  private caliper(v: HandView) {
    const f = v.features;
    if (!f || f.fist || f.curl[1]! > 0.8) return;
    let show = clamp((0.085 - v.pinch) / 0.025) * v.fade * v.suit.assembly;
    if (show < 0.02 || v.facing < -0.6) return;
    const { pen, k, p, q } = this;
    if (!this.at(v, 4, p) || !this.at(v, 8, q)) return;
    show *= this.free((p.x + q.x) / 2, (p.y + q.y) / 2);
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
    for (const e of [p, q])
      pen.line(
        e.x + nx * (o - 12 * k),
        e.y + ny * (o - 12 * k),
        e.x + nx * (o + 5 * k),
        e.y + ny * (o + 5 * k),
        1.3 * k,
        PALE,
        show,
      );
    pen.line(p.x + nx * o, p.y + ny * o, q.x + nx * o, q.y + ny * o, 1.3 * k, PALE, show);
    pen.text(
      `${(v.pinch * 100).toFixed(1)} cm`,
      (p.x + q.x) / 2 + nx * (o + 14 * k),
      (p.y + q.y) / 2 + ny * (o + 14 * k) + 4 * k,
      13.5 * k,
      WHITE,
      show,
      nx >= 0 ? 'left' : 'right',
    );
  }

  /** Charge of the palm light, on the light itself. */
  private lens(v: HandView, time: number) {
    const c = this.charge[v.side];
    if (c < 0.03 || v.facing < 0.5) return;
    const { k, p, pen } = this;
    const { lens } = v.rig;
    if (!this.app.stage.project(lens[0]!, lens[1]!, lens[2]!, p)) return;
    const r = this.perMetre(v) * 0.031;
    pen.circle(p.x, p.y, r, 1 * k, PALE, 0.35 * c);
    pen.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + TAU * c, 3 * k, PALE, 0.95);
    pen.circle(p.x, p.y, r + 9 * k, 5 * k, BLUE, 0.55 * c, 48, 0.22, time / 2600);
    if (v.suit.charge === 1) {
      const open = (15 + 2.5 * Math.sin(time / 90)) * k;
      for (let i = 0; i < 4; i++) {
        const a = i * (TAU / 4) + TAU / 8;
        pen.arc(p.x, p.y, r + open, a - 0.2, a + 0.2, 3 * k, WHITE, 0.95);
      }
      const y = Math.min(p.y + r + 40 * k, (this.open?.y1 ?? pen.height) - 14 * k);
      if (this.shots < 3) this.label('Push your palm forward', p.x, y, 14 * k, 0.95, 'center');
    }
  }

  /** Says what a held pose is about to do, next to the hand that holds it. */
  private holding(dt: number) {
    const { hold, views } = this.app;
    if (hold.progress > 0.12) this.holdLabel = hold.label;
    this.held = lerp(this.held, hold.progress > 0.12 ? 1 : 0, 1 - Math.exp(-dt / 60));
    if (this.held < 0.03) return;
    const v = views.right.live ? views.right : views.left;
    const { k, p, pen, held } = this;
    if (!this.at(v, 9, p)) return;
    const above = { x: 0, y: 0 };
    this.at(v, 12, above);
    const y = Math.max(190 * k, Math.min(p.y, above.y) - 62 * k);
    const x = clamp(p.x, 170 * k, pen.width - 170 * k);
    const colour = this.holdLabel === 'Taking control' ? RED : PALE;
    pen.circle(x, y, 23 * k, 5 * k, colour, 0.35 * held, 40, 0.2);
    pen.circle(x, y, 17 * k, 1.4 * k, colour, 0.4 * held);
    pen.arc(x, y, 17 * k, -Math.PI / 2, -Math.PI / 2 + TAU * hold.progress, 4.5 * k, colour, held);
    this.label(this.holdLabel, x, y - 36 * k, 16 * k, held, 'center');
  }

  /** The pointer of a hand that uses the page. */
  private cursor(time: number) {
    const { state } = this.app.air;
    if (!state.visible) return;
    const { k, pen } = this;
    const x = state.x * pen.width;
    const y = state.y * pen.height;
    const on = !!state.target;
    const r = (state.pressed ? 9 : on ? 17 : 13) * k;
    pen.circle(x, y, r, (on ? 2.6 : 1.6) * k, on ? PALE : WHITE, state.dwell ? 0.4 : 0.95);
    pen.circle(x, y, r + 6 * k, 4 * k, BLUE, on ? 0.9 : 0.45, 4, 0.35, time / 900);
    if (state.dwell) pen.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + TAU * state.dwell, 3.4 * k, WHITE, 1);
    pen.dot(x, y, 2.4 * k, WHITE, 1);
  }

  // -- the room ----------------------------------------------------------------------------------------------------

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
    const { k, p, q } = this;
    this.targets = this.targets.filter((t) => t.alpha > 0.01 || time - t.seen < 100);
    for (const t of this.targets) {
      const live = settings.objects && time - t.seen < 2300;
      t.alpha = lerp(t.alpha, live ? 1 : 0, 1 - Math.exp(-dt / 180));
      const e = 1 - Math.exp(-dt / 160);
      for (let i = 0; i < 4; i++) t.box[i] = lerp(t.box[i]!, t.aim[i]!, e);
      if (get().mode === 'hologram') continue;
      stage.fromImage(t.box[0], t.box[1], p);
      stage.fromImage(t.box[0] + t.box[2], t.box[1] + t.box[3], q);
      const c = Math.min(18 * k, (q.x - p.x) / 4, (q.y - p.y) / 4);
      const a = (detailed ? 1 : 0.85) * t.alpha;
      this.corners(p.x, p.y, q.x, q.y, c, AMBER, a);
      const y = Math.max(24 * k, p.y - 9 * k);
      const name = t.name[0]!.toUpperCase() + t.name.slice(1);
      this.label(`${name}  ${Math.round(t.score * 100)} %`, p.x + 4 * k, y, 13.5 * k, t.alpha, 'left', AMBER);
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
    const { k, p, q } = this;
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
    this.corners(p.x - o, p.y - o, q.x + o, q.y + o, 16 * k, PALE, 0.95);
    const y = Math.max(96 * k, p.y - o - 10 * k);
    this.label(v.side === 'left' ? 'Left' : 'Right', p.x - o, y, 15 * k, 1);
    const extra =
      stage === 'track'
        ? `no. ${id}, ${((time - v.live!.since) / 1000).toFixed(1)} s`
        : `${Math.round(score * 100)} %`;
    this.label(extra, q.x + o, y, 13 * k, 0.95, 'right', PALE);
  }

  /** The points exactly as the network returned them. */
  private raw(v: HandView) {
    const { k, p, pen } = this;
    const { image } = v.live!.seen;
    for (let i = 0; i < 21; i++) {
      this.app.stage.fromImage(image[i * 3]!, image[i * 3 + 1]!, p);
      pen.line(p.x - 5 * k, p.y, p.x + 5 * k, p.y, 1.6 * k, PALE, 1);
      pen.line(p.x, p.y - 5 * k, p.x, p.y + 5 * k, 1.6 * k, PALE, 1);
      pen.text(String(i), p.x + 7 * k, p.y - 6 * k, 11.5 * k, WHITE, 0.9);
    }
  }

  /** The fitted hand: bones of fixed length, joints that only bend the way joints do. */
  private skeleton(v: HandView, angles: boolean, alpha: number) {
    const { k, p, q, pen } = this;
    for (let i = 0; i < BONES.length; i += 2) {
      this.at(v, BONES[i]!, p);
      this.at(v, BONES[i + 1]!, q);
      pen.line(p.x, p.y, q.x, q.y, 2 * k, WHITE, 0.9 * alpha);
    }
    const j = v.rig.kin.joints;
    const mid = j[29]!;
    for (let i = 0; i < 21; i++) {
      this.at(v, i, p);
      // Nearer joints are larger.
      pen.dot(p.x, p.y, clamp(4 + (j[i * 3 + 2]! - mid) * 32, 2, 7) * k, PALE, alpha);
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
        const x = p.x + ((q.y - p.y) / n) * 19 * k;
        const y = p.y - ((q.x - p.x) / n) * 19 * k + 4 * k;
        this.label(`${degrees}°`, x, y, 12.5 * k, 1, 'center');
      }
    }
  }

  private trail(v: HandView, time: number, strong: boolean) {
    const { p, pen, k } = this;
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
    for (let i = 1; i < t.length; i++)
      pen.line(
        t[i - 1]!.x,
        t[i - 1]!.y,
        t[i]!.x,
        t[i]!.y,
        (strong ? 3 : 2) * k,
        PALE,
        (strong ? 0.95 : 0.55) * (i / t.length),
      );
  }

  /** Where the hand will be over the next tenth of a second. */
  private ahead(v: HandView) {
    const { k, p, pen } = this;
    const { estimate, time } = v.live!;
    for (let ms = 0; ms <= 100; ms += 20) {
      const pose = estimate.read(time + ms);
      this.app.stage.project(pose.position[0]!, pose.position[1]!, pose.position[2]!, p);
      pen.dot(p.x, p.y, (7 - ms / 25) * k, PALE, 1 - ms / 130);
      if (ms === 100) this.label('+100 ms', p.x + 12 * k, p.y + 4 * k, 12.5 * k, 0.95);
    }
    estimate.read(time);
  }

  private context(detailed: boolean) {
    const { vision, stage } = this.app;
    const { k, p, q, pen } = this;
    const lines = (
      points: Float32Array,
      stride: number,
      pairs: readonly number[],
      alpha: number,
      width: number,
      sure = 0,
    ) => {
      for (let i = 0; i < pairs.length; i += 2) {
        const a = pairs[i]! * stride;
        const b = pairs[i + 1]! * stride;
        if (sure && (points[a + 3]! < sure || points[b + 3]! < sure)) continue;
        stage.fromImage(points[a]!, points[a + 1]!, p);
        stage.fromImage(points[b]!, points[b + 1]!, q);
        pen.line(p.x, p.y, q.x, q.y, width, PALE, alpha);
      }
    };
    const body = vision.body?.points;
    if (body) {
      lines(body, 4, BODY, 0.65, 1.8 * k, 0.5);
      for (const i of [11, 12, 13, 14]) {
        if (body[i * 4 + 3]! < 0.5) continue;
        stage.fromImage(body[i * 4]!, body[i * 4 + 1]!, p);
        pen.dot(p.x, p.y, 4.5 * k, WHITE, 0.85);
      }
    }
    const { points, head } = vision.face ?? {};
    if (points && head) {
      pen.glow = 0.2;
      if (detailed) lines(points, 3, FACE_MESH, 0.3, 1);
      pen.glow = 0.55;
      lines(points, 3, FACE_OUTLINE, 0.85, 1.4 * k);
      stage.fromImage(points[10 * 3]!, points[10 * 3 + 1]!, p);
      const turn =
        Math.abs(head.yaw) < 4
          ? 'facing you'
          : `${Math.round(Math.abs(head.yaw))}° ${head.yaw > 0 ? 'right' : 'left'}`;
      const text = `Head ${Math.round(Math.hypot(head.x, head.y, head.z) * 100)} cm, ${turn}`;
      this.label(text, p.x, Math.max(190 * k, p.y - 22 * k), 13 * k, 0.95, 'center');
    }
  }
}
