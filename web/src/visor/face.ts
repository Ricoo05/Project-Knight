// Your face as the camera reads it: a lens that follows the eye, and a live scan next to it. The numbers are
// measured from 478 points, for this picture only. Nothing is stored and nobody is recognised.

import type { Knight } from '../app/knight.ts';
import { get } from '../app/store.ts';
import { Smoothed } from '../core/filter.ts';
import { clamp, lerp } from '../core/math.ts';
import type { FaceSeen } from '../workers/messages.ts';
import { FACE_MESH, FACE_OUTLINE } from './face-lines.ts';
import type { Layout } from './layout.ts';
import { BLUE, GLASS, NIGHT, PALE, type Pen, WHITE } from './pen.ts';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** Corner, corner, two points on the upper lid and the two below them, iris, edge of the iris. */
const EYES = {
  left: [362, 263, 385, 387, 380, 373, 473, 474, 476],
  right: [133, 33, 160, 158, 144, 153, 468, 469, 471],
} as const;

const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
const approach = (from: number, to: number, dt: number, ms: number) => lerp(from, to, 1 - Math.exp(-dt / ms));

export class FaceWatch {
  /** 0 to 1: how much of this is on the visor. */
  presence = 0;
  /** How open the eyes are, 0 to 1, compared with your own widest. */
  open = 1;
  /** Blinks in the last minute, and since when they are counted. */
  readonly blinks: number[] = [];
  counting = 0;
  /** Window pixels: the eye, the size of its lens, and the outline of the face. */
  readonly eye = { x: 0, y: 0 };
  lens = 80;
  readonly box = { x0: 0, y0: 0, x1: 0, y1: 0 };

  private readonly app: Knight;
  private readonly pen: Pen;
  private seen: FaceSeen | null = null;
  /** Eye, other eye, left, right, top and bottom of the face, in shares of the picture. */
  /** How far the helmet hides the face, 0 to 1. */
  private masked = 0;
  private readonly track = new Smoothed({ noise: Array(8).fill(0.0016), calm: 0.05, agile: 9 });
  private readonly now = new Float64Array(8);
  private readonly iris = { x: 0, y: 0, r: 8 };
  private readonly gaze = { x: 0, y: 0, toX: 0, toY: 0 };
  private readonly turn = { yaw: 0, pitch: 0, roll: 0, distance: 0 };
  private widest = 0.22;
  private raw = 1;
  private shut = false;
  private since = 0;
  private away = 1e9;
  private readonly panel = { x: 0, y: 0, placed: false };
  private readonly size = { w: 252, h: 138 };
  /** Points of the small model, turned and scaled. */
  private readonly model = new Float32Array(478 * 3);

  constructor(app: Knight, pen: Pen) {
    this.app = app;
    this.pen = pen;
  }

  /** The centre of the light on the picture, as shares of the window. */
  get spot() {
    const { pen, box } = this;
    return { x: (box.x0 + box.x1) / 2 / pen.width, y: (box.y0 + box.y1) / 2 / pen.height };
  }

  /** What is under a click: the lens, the scan or nothing. */
  touch(x: number, y: number): 'lens' | 'scan' | null {
    if (this.presence < 0.5) return null;
    if (Math.hypot(x - this.eye.x, y - this.eye.y) < this.lens * 1.1) return 'lens';
    const { panel, size } = this;
    const inside = x > panel.x - 20 && x < panel.x + size.w && y > panel.y && y < panel.y + size.h;
    return panel.placed && inside ? 'scan' : null;
  }

  private take(face: FaceSeen) {
    this.seen = face;
    const { points: p, head } = face;
    if (!p || !head) return;
    const { latest } = this.app.vision;
    const aspect = latest ? latest.width / latest.height : 16 / 9;
    // In the mirror your left eye is on the left.
    const [a, b, u1, u2, l1, l2, iris, e1, e2] = EYES.left;
    const middle = (eye: readonly number[], d: number) => (p[eye[0]! * 3 + d]! + p[eye[1]! * 3 + d]!) / 2;
    const xs = [p[234 * 3]!, p[454 * 3]!];
    this.track.push(
      [
        middle(EYES.left, 0),
        middle(EYES.left, 1),
        middle(EYES.right, 0),
        middle(EYES.right, 1),
        Math.min(...xs),
        Math.max(...xs),
        p[10 * 3 + 1]!,
        p[152 * 3 + 1]!,
      ],
      face.time,
    );
    const far = (i: number, j: number) =>
      Math.hypot(
        (p[i * 3]! - p[j * 3]!) * aspect,
        p[i * 3 + 1]! - p[j * 3 + 1]!,
        (p[i * 3 + 2]! - p[j * 3 + 2]!) * aspect,
      );
    const wide = far(a, b) || 1;
    const lids = (far(u1, l1) + far(u2, l2)) / 2 / wide;
    const o = EYES.right;
    const other = (far(o[2], o[4]) + far(o[3], o[5])) / 2 / (far(o[0], o[1]) || 1);
    const both = (lids + other) / 2;
    this.widest =
      both > this.widest ? lerp(this.widest, both, 0.25) : lerp(this.widest, Math.max(both, 0.2), 0.002);
    this.raw = clamp((both - 0.075) / (this.widest * 0.94 - 0.075));
    if (this.raw < 0.38 && !this.shut) {
      this.shut = true;
      this.blinks.push(face.time);
    } else if (this.raw > 0.6) this.shut = false;
    while (this.blinks.length && face.time - this.blinks[0]! > 60000) this.blinks.shift();
    const half = Math.abs(p[a * 3]! - p[b * 3]!) / 2 || 1;
    this.gaze.toX = clamp((p[iris * 3]! - middle(EYES.left, 0)) / half, -1, 1);
    this.gaze.toY = clamp((p[iris * 3 + 1]! - middle(EYES.left, 1)) / half / aspect, -1, 1);
    this.iris.r = Math.hypot(p[e1 * 3]! - p[e2 * 3]!, (p[e1 * 3 + 1]! - p[e2 * 3 + 1]!) / aspect) / 2;
  }

  draw(l: Layout, time: number, dt: number) {
    const { app, pen, now } = this;
    const { k } = l;
    const { camera, mode } = get();
    const { face } = app.vision;
    if (face && face !== this.seen) this.take(face);
    const seen = camera === 'live' && !!face?.head && time - face.time < 900;
    const want = seen && mode === 'suit' ? 1 : 0;
    this.away = seen ? 0 : this.away + dt;
    if (want && this.presence < 0.02) {
      this.since = time;
      if (!this.counting || this.away > 5000) {
        this.counting = time;
        this.blinks.length = 0;
      }
    }
    this.presence = want ? Math.min(1, this.presence + dt / 260) : Math.max(0, this.presence - dt / 200);
    if (!this.track.started) return;

    // The picture shows a moment ago. The lens belongs to that moment, or it would run ahead of the eye.
    this.track.read(time - app.delay, now);
    const { stage } = app;
    const p = { x: 0, y: 0 };
    stage.fromImage(now[0]!, now[1]!, p);
    Object.assign(this.eye, p);
    stage.fromImage(now[2]!, now[3]!, p);
    const apart = Math.hypot(p.x - this.eye.x, p.y - this.eye.y);
    stage.fromImage(now[4]!, now[6]!, p);
    this.box.x0 = p.x;
    this.box.y0 = p.y;
    stage.fromImage(now[5]!, now[7]!, p);
    this.box.x1 = p.x;
    this.box.y1 = p.y;
    const tall = this.box.y1 - this.box.y0;
    this.lens = approach(this.lens, clamp(Math.max(apart * 0.78, tall * 0.27), 46 * k, 170 * k), dt, 90);
    this.open = approach(this.open, this.raw, dt, 38);
    this.gaze.x = approach(this.gaze.x, this.gaze.toX, dt, 60);
    this.gaze.y = approach(this.gaze.y, this.gaze.toY, dt, 60);
    const head = face?.head;
    if (head) {
      this.turn.yaw = approach(this.turn.yaw, head.yaw, dt, 90);
      this.turn.pitch = approach(this.turn.pitch, head.pitch, dt, 90);
      this.turn.roll = approach(this.turn.roll, head.roll, dt, 90);
      this.turn.distance = approach(this.turn.distance, Math.hypot(head.x, head.y, head.z), dt, 160);
    }
    if (this.presence <= 0) {
      this.panel.placed = false;
      return;
    }
    const age = time - this.since;
    pen.bent = 0;
    pen.depth = 0;
    if (this.masked < 0.5) this.scan(age, face?.points ?? null);
    pen.alpha = this.presence;
    // Behind the closed visor there is no eye to follow.
    const helmet = app.body.suit;
    this.masked = approach(this.masked, get().suited && helmet.assembly > 0.72 ? 1 : 0, dt, 160);
    pen.alpha = this.presence * (1 - this.masked);
    if (this.masked < 0.98) this.ring(l, time, ease((age - 500) / 900));
    pen.drawn = 1;
    pen.alpha = this.presence;
    this.report(l, time, dt, ease((age - 900) / 700));
    pen.alpha = 1;
    pen.drawn = 1;
  }

  /** The first look at a new face: a line of light runs down over all points and back. */
  private scan(age: number, points: Float32Array | null) {
    if (!points || age > 1500) return;
    const { pen, box, app } = this;
    const tall = box.y1 - box.y0;
    const t = age / 1500;
    const line = box.y0 - tall * 0.15 + tall * 1.3 * (t < 0.6 ? t / 0.6 : 1 - (t - 0.6) / 0.4);
    const p = { x: 0, y: 0 };
    const q = { x: 0, y: 0 };
    pen.glow = 0.3;
    pen.alpha = clamp((1 - t) * 4);
    for (let i = 0; i < FACE_MESH.length; i += 2) {
      const a = FACE_MESH[i]! * 3;
      const b = FACE_MESH[i + 1]! * 3;
      app.stage.fromImage(points[a]!, points[a + 1]!, p);
      const d = (p.y - line) / tall;
      const s = Math.exp(-d * d * 70) + 0.1;
      app.stage.fromImage(points[b]!, points[b + 1]!, q);
      pen.line(p.x, p.y, q.x, q.y, 1.1, PALE, s * 0.8);
    }
    const mid = (box.x0 + box.x1) / 2;
    const wide = (box.x1 - box.x0) * 0.72;
    pen.glow = 1;
    pen.line(mid - wide, line, mid + wide, line, 1.6, WHITE, 0.9);
    pen.alpha = 1;
  }

  /** The lens over the eye. Every part of it follows something. */
  private ring(l: Layout, time: number, on: number) {
    if (on <= 0) return;
    const { pen, turn, open, gaze } = this;
    const { x, y } = this.eye;
    const { k } = l;
    const R = this.lens * (1.35 - 0.35 * on);
    const slow = time / 1000;
    const roll = turn.roll * DEG;
    pen.glow = 0.8;
    pen.drawn = on;

    // The outer ring is an instrument for the tilt of the head: the ticks stay level.
    pen.circle(x, y, R, 1.3 * k, PALE, 0.7);
    pen.arc(x, y, R * 0.945, Math.PI * 0.72 - roll, Math.PI * 1.72 - roll, R * 0.062, PALE, 0.85, 46, 0.2);
    pen.arc(x, y, R * 1.055, Math.PI * 1.02 - roll, Math.PI * 1.3 - roll, 3.2 * k, WHITE, 0.95);
    pen.arc(x, y, R * 1.055, -0.28 - roll, 0.34 - roll, 2 * k, PALE, 0.7);

    // Broad blue segments, turning.
    for (const [a, b] of [
      [0, 1.12],
      [1.3, 1.72],
      [2.9, 4.3],
    ] as const) {
      const s = slow * 0.32;
      pen.arc(x, y, R * 0.79, a + s, b + s, R * 0.135, BLUE, 0.5);
      pen.arc(x, y, R * 0.86, a + s, b + s, 1.4 * k, PALE, 0.95);
      pen.arc(x, y, R * 0.722, a + s, b + s, 1.1 * k, PALE, 0.6);
    }
    pen.circle(x, y, R * 0.62, R * 0.05, WHITE, 0.98, 26, 0.6, -slow * 0.24);
    pen.circle(x, y, R * 0.555, 1.4 * k, PALE, 0.9);
    pen.circle(x, y, R * 0.51, R * 0.03, BLUE, 0.7, 72, 0.3);

    // How open the eyes are. It shuts when you blink.
    const span = 0.62 * open;
    pen.arc(x, y, R * 0.79, Math.PI / 2 - 0.62, Math.PI / 2 + 0.62, R * 0.15, BLUE, 0.35);
    if (span > 0.02) pen.arc(x, y, R * 0.79, Math.PI / 2 - span, Math.PI / 2 + span, R * 0.15, WHITE, 0.92);

    // The iris itself.
    const wide = this.app.stage;
    const a = { x: 0, y: 0 };
    const b = { x: 0, y: 0 };
    wide.fromImage(0, 0, a);
    wide.fromImage(this.iris.r, 0, b);
    const ir = Math.max(3 * k, b.x - a.x);
    const reach = ir * 2.4;
    const ix = x + gaze.x * reach;
    const iy = y + gaze.y * reach;
    pen.circle(ix, iy, ir * 1.06, 1.4 * k, WHITE, 0.85 * clamp(open * 1.6 - 0.3));
    for (let i = 0; i < 4; i++) {
      const t = i * (TAU / 4);
      pen.line(
        ix + Math.cos(t) * ir * 1.5,
        iy + Math.sin(t) * ir * 1.5,
        ix + Math.cos(t) * ir * 2.2,
        iy + Math.sin(t) * ir * 2.2,
        1.4 * k,
        PALE,
        0.85,
      );
    }

    // A second, small dial shows where the head points.
    const r = R * 0.36;
    const dx = x - R * 1.16;
    const dy = y + R * 1.02;
    const n = Math.hypot(dx - x, dy - y);
    pen.line(
      x + ((dx - x) / n) * R * 1.02,
      y + ((dy - y) / n) * R * 1.02,
      dx - ((dx - x) / n) * r,
      dy - ((dy - y) / n) * r,
      1.2 * k,
      PALE,
      0.8,
    );
    pen.circle(dx, dy, r, 1.4 * k, PALE, 0.9);
    pen.circle(dx, dy, r * 0.8, r * 0.16, BLUE, 0.85, 20, 0.45, slow * 0.18);
    pen.circle(dx, dy, r * 0.58, 1.1 * k, PALE, 0.65);
    pen.line(dx - r * 0.58, dy, dx + r * 0.58, dy, 1, PALE, 0.35);
    pen.line(dx, dy - r * 0.58, dx, dy + r * 0.58, 1, PALE, 0.35);
    const hx = clamp(turn.yaw / 34, -1, 1) * r * 0.5;
    const hy = clamp(-turn.pitch / 28, -1, 1) * r * 0.5;
    pen.dot(dx + hx, dy + hy, r * 0.13, WHITE, 1);
    pen.arc(dx, dy, r * 1.2, 2.2, 3.4, 2.4 * k, PALE, 0.8);
  }

  /** The scan of the head, turning slowly, with what was measured on it. */
  private report(l: Layout, time: number, dt: number, on: number) {
    if (on <= 0) return;
    const { pen, turn, box, app, panel } = this;
    const { k } = l;
    const wide = 252 * k;
    const high = 138 * k;
    this.size.w = wide;
    this.size.h = high;
    const tall = box.y1 - box.y0;
    const tx = clamp(box.x1 + 34 * k, l.open.x0 + 240 * k, l.open.x1 - wide - 6 * k);
    const ty = clamp(box.y1 - tall * 0.3, l.open.y0 + 30 * k, l.open.y1 - high - 14 * k);
    if (!panel.placed) Object.assign(panel, { x: tx, y: ty, placed: true });
    panel.x = approach(panel.x, tx, dt, 260);
    panel.y = approach(panel.y, ty, dt, 260);
    const { x, y } = panel;
    pen.glow = 0;
    pen.pane(
      x - 40 * k,
      y - 6 * k,
      x + 130 * k,
      y - 6 * k,
      x + 130 * k,
      y + high,
      x - 40 * k,
      y + high,
      NIGHT,
      0.74 * on,
      0,
      1,
      1,
      0,
    );
    pen.glow = 0.5;
    pen.drawn = on;

    // From the cheek to the report.
    const cy = Math.min(y + 12 * k, box.y1 - tall * 0.24);
    pen.line(box.x1 - (box.x1 - box.x0) * 0.1, cy, x - 14 * k, y + 1, 1.1 * k, PALE, 0.7);
    pen.dot(box.x1 - (box.x1 - box.x0) * 0.1, cy, 3 * k, WHITE, 0.9);
    pen.line(x - 14 * k, y + 1, x + 122 * k, y + 1, 1.1 * k, PALE, 0.7);

    const count = this.blinks.length;
    const minutes = Math.min(1, (time - this.counting) / 60000);
    const side = (v: number, less: string, more: string) =>
      Math.abs(v) < 3 ? 'straight' : `${Math.round(Math.abs(v))}° ${v < 0 ? less : more}`;
    const rows: [string, string][] = [
      ['Distance', `${Math.round(turn.distance * 100)} cm`],
      ['Turned', side(turn.yaw, 'left', 'right')],
      ['Tilted', side(turn.pitch, 'down', 'up')],
      ['Eyes', this.open < 0.3 ? 'closed' : `${Math.round(this.open * 100)} % open`],
      ['Blinks', minutes > 0.16 ? `${Math.round(count / minutes)} a minute` : `${count}`],
    ];
    rows.forEach(([name, value], i) => {
      const at = y + (21 + i * 20.5) * k;
      pen.text(name, x - 14 * k, at, 13 * k, PALE, 0.8);
      pen.text(value, x + 122 * k, at, 13 * k, WHITE, 0.98, 'right');
    });

    // The model stands on a ring of light.
    const mx = x + 138 * k;
    const mw = 114 * k;
    pen.pane(mx, y, mx + mw, y, mx + mw, y + high, mx, y + high, GLASS, 0.62);
    pen.pane(mx, y, mx + mw, y, mx + mw, y + high, mx, y + high, BLUE, 0.16, 0.2, 0.2, 1, 1);
    pen.line(mx, y, mx + mw, y, 1.2 * k, PALE, 0.8);
    pen.line(mx, y + high, mx + mw, y + high, 1.2 * k, PALE, 0.8);
    pen.line(mx, y, mx, y + high, 1, BLUE, 0.7);
    pen.line(mx + mw, y, mx + mw, y + high, 1, BLUE, 0.7);
    pen.line(mx - 3 * k, y + 8 * k, mx - 3 * k, y + 34 * k, 3 * k, PALE, 0.9);
    const { points } = app.vision.face ?? {};
    if (!points) return;
    this.shape(points, Math.sin(time / 1900) * 0.6);
    const px = mx + mw / 2;
    const py = y + high * 0.46;
    const size = high * 0.68;
    const { model } = this;
    const oval = (cy2: number, r: number, alpha: number) => {
      for (let i = 0; i < 36; i++) {
        const a0 = (i / 36) * TAU;
        const a1 = ((i + 1) / 36) * TAU;
        pen.line(
          px + Math.cos(a0) * r,
          cy2 + Math.sin(a0) * r * 0.2,
          px + Math.cos(a1) * r,
          cy2 + Math.sin(a1) * r * 0.2,
          1.2 * k,
          PALE,
          alpha,
        );
      }
    };
    pen.glow = 0.7;
    oval(y + high - 15 * k, mw * 0.36, 0.85);
    oval(y + high - 15 * k, mw * 0.24, 0.45);
    pen.glow = 0;
    const draw = (pairs: readonly number[], width: number, colour: typeof PALE, strength: number) => {
      for (let i = 0; i < pairs.length; i += 2) {
        const a = pairs[i]! * 3;
        const b = pairs[i + 1]! * 3;
        const depth = clamp(0.62 - (model[a + 2]! + model[b + 2]!) * 0.9, 0.05, 1);
        pen.line(
          px + model[a]! * size,
          py + model[a + 1]! * size,
          px + model[b]! * size,
          py + model[b + 1]! * size,
          width,
          colour,
          strength * depth,
        );
      }
    };
    draw(FACE_MESH, 0.9, BLUE, 0.75);
    draw(FACE_OUTLINE, 1.2 * k, WHITE, 0.95);
  }

  /** Centres the points of the face, brings them to height 1 and turns them. */
  private shape(points: Float32Array, turn: number) {
    const { model, app } = this;
    const { latest } = app.vision;
    const aspect = latest ? latest.width / latest.height : 16 / 9;
    const top = 10 * 3;
    const chin = 152 * 3;
    const cx = (points[234 * 3]! + points[454 * 3]!) / 2;
    const cy = (points[top + 1]! + points[chin + 1]!) / 2;
    const cz = (points[234 * 3 + 2]! + points[454 * 3 + 2]!) / 2;
    const tall =
      Math.hypot((points[top]! - points[chin]!) * aspect, points[top + 1]! - points[chin + 1]!) || 1;
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    for (let i = 0; i < 478 * 3; i += 3) {
      const x = ((points[i]! - cx) * aspect) / tall;
      const y = (points[i + 1]! - cy) / tall;
      const z = ((points[i + 2]! - cz) * aspect) / tall + 0.18;
      const near = 1 / (1 + (z * c - x * s) * 0.3);
      model[i] = (x * c + z * s) * near;
      model[i + 1] = y * near;
      model[i + 2] = z * c - x * s;
    }
  }
}
