// The inside of the helmet. Everything on it is live: the computer, the camera, your head, your hands and the
// voice. It is drawn anew for every picture and floats a little when the head moves.

import type { HandView, Knight } from '../app/knight.ts';
import { get, type Mode } from '../app/store.ts';
import { FINGER_NAMES } from '../core/hand-model.ts';
import { clamp, lerp } from '../core/math.ts';
import { useLab } from '../lab/lab.ts';
import { FINISH_NAMES, FINISHES } from '../render/finishes.ts';
import { COAST } from './coast.ts';
import { FaceWatch } from './face.ts';
import { ICONS, type Icon } from './icons.ts';
import { areas, arrange, type Layout, TOOLS, type ToolName, VIEWS } from './layout.ts';
import { AMBER, BLUE, type Colour, GLASS, NIGHT, PALE, Pen, RED, WHITE } from './pen.ts';
import { Sight } from './sight.ts';
import { border, height, sunAt } from './sky.ts';

/** A gauge is open at the bottom. */
const START = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;
export const BARS = 24;

export interface Machine {
  cores: number[];
  used: number;
  total: number;
  card: { load: number; heat: number } | null;
  down: number;
  up: number;
}

const ease = (t: number) => 1 - (1 - clamp(t)) ** 3;
const hex = (s: string): Colour => {
  const n = Number.parseInt(s.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
};
const two = (n: number) => String(n).padStart(2, '0');
const speed = (bytes: number) =>
  bytes < 1e5 ? `${Math.round(bytes / 1e3)} kB/s` : `${(bytes / 1e6).toFixed(1)} MB/s`;

export class Visor {
  readonly pen = new Pen();
  readonly sight: Sight;
  readonly face: FaceWatch;
  layout: Layout = arrange(1536, 786, 'suit');
  /** The control under the mouse, the keyboard focus or a pointing hand. */
  hot = '';
  machine: Machine | null = null;
  /** Loudness of the voice in each band, 0 to 1. */
  readonly sound = new Float32Array(BARS);

  private readonly app: Knight;
  private readonly shown = new Map<string, number>();
  private readonly bend = { left: [0, 0, 0, 0, 0], right: [0, 0, 0, 0, 0] };
  private readonly drift = { x: 0, y: 0, vx: 0, vy: 0 };
  private dt = 16;
  private time = 0;
  private born = 0;
  private mode: Mode = 'suit';
  private wing = 136;
  private foot = 150;
  private area = '';
  private readonly places = { views: [] as { x: number; y: number }[], named: 1 };

  constructor(app: Knight) {
    this.app = app;
    this.sight = new Sight(app, this.pen);
    this.face = new FaceWatch(app, this.pen);
  }

  resize(w: number, h: number, ratio: number) {
    this.pen.resize(w, h, ratio);
    this.arrange();
    this.wing = this.layout.wing;
    this.foot = this.layout.foot;
    this.places.views = this.layout.views.map((v) => ({ ...v }));
    this.places.named = this.layout.named;
  }

  arrange() {
    const { mode, panel } = get();
    this.mode = mode;
    this.layout = arrange(this.pen.width, this.pen.height, mode, panel);
  }

  /** Builds the visor up, piece by piece. */
  open() {
    this.born = 0;
  }

  draw(time: number, dt: number) {
    const { pen, layout: l } = this;
    const { compact, mode, panel, camera } = get();
    this.dt = dt;
    this.time = time;
    this.sight.k = compact ? 0.8 : l.k;
    this.sight.open = compact ? null : l.open;
    this.sight.draw(time, dt);
    if (compact) return this.small();
    if (!this.born) this.born = time;
    if (mode !== this.mode) this.arrange();
    const age = time - this.born;
    this.float(dt);
    const e = 1 - Math.exp(-dt / 110);
    this.wing = lerp(this.wing, l.wing, e);
    this.foot = lerp(this.foot, l.foot, e);
    this.places.named = lerp(this.places.named, l.named, e);
    l.views.forEach((v, i) => {
      const p = this.places.views[i]!;
      p.x = lerp(p.x, v.x, e);
      p.y = lerp(p.y, v.y, e);
    });
    if (panel !== 'help') this.face.draw(l, time, dt);

    this.shade(l);

    pen.bent = 1;
    pen.alpha = 1;
    const step = (from: number, ms: number) => {
      pen.drawn = ease((age - from) / ms);
      return pen.drawn > 0;
    };
    pen.depth = 0.35;
    if (step(0, 900)) this.frame(l);
    pen.depth = 0.5;
    if (step(350, 700)) this.clock(l);
    if (step(500, 700)) this.tools(l);
    const full = this.tween('full', mode === 'elements' ? 0 : 1, 140);
    pen.depth = 0.65;
    pen.alpha = full;
    if (full > 0.01) {
      if (step(500, 900)) this.processor(l);
      if (step(600, 900)) this.memory(l);
      if (step(700, 900)) this.hand(l, this.app.views.left);
      if (step(800, 900)) this.hand(l, this.app.views.right);
    }
    pen.depth = 0.85;
    const side = this.tween('side', mode === 'suit' || mode === 'hologram' ? (panel ? 0 : 1) : 0, 120);
    pen.alpha = side;
    if (side > 0.01 && step(700, 1000)) {
      this.pitch(l);
      this.world(l);
      this.camera(l);
      this.view(l);
    }
    pen.alpha = 1;
    if (step(800, 800)) this.views(l);
    if (step(1000, 700)) {
      this.depths(l);
      this.finishes(l);
    }
    pen.depth = 0.5;
    if (step(900, 800)) this.voice(l);
    if (camera === 'live' && mode !== 'elements' && step(900, 800)) this.heading(l);
    this.asked(l);
    pen.drawn = 1;
    pen.alpha = 1;
  }

  /** The small window over other programs keeps a thin version of the frame. */
  private small() {
    const { pen, sound } = this;
    const { width: w, height: h } = pen;
    const { armed, voice } = get();
    const on = this.tween('in control', armed ? 1 : 0, 120);
    const edge = on > 0.5 ? RED : PALE;
    pen.bent = pen.depth = pen.glow = 0;
    pen.alpha = pen.drawn = 1;
    pen.pane(0, 0, w, 0, w, 72, 0, 72, NIGHT, 0.88, 1, 1, 0, 0);
    pen.pane(0, h - 112, w, h - 112, w, h - 50, 0, h - 50, NIGHT, 0.9, 0, 0, 1, 1);
    pen.pane(0, h - 50, w, h - 50, w, h, 0, h, NIGHT, 0.9);
    pen.glow = 0.7;
    const m = 5;
    const c = 17;
    const path = [
      m + c,
      m,
      w - m - c,
      m,
      w - m,
      m + c,
      w - m,
      h - m - c,
      w - m - c,
      h - m,
      m + c,
      h - m,
      m,
      h - m - c,
      m,
      m + c,
    ];
    for (let i = 0; i < path.length; i += 2) {
      const j = (i + 2) % path.length;
      const corner = i % 4 === 2;
      pen.line(path[i]!, path[i + 1]!, path[j]!, path[j + 1]!, corner ? 3 : 1.3, corner ? edge : BLUE, 0.95);
    }
    pen.line(w / 2 - 34, m, w / 2 + 34, m, 3, edge, 0.95);
    pen.line(m, h / 2 - 26, m, h / 2 + 26, 3, edge, 0.95);
    pen.line(w - m, h / 2 - 26, w - m, h / 2 + 26, 3, edge, 0.95);
    this.icon('helm', 31, 29, 25, WHITE, 0.95, 1.6);
    if (armed) return;
    for (let i = 0; i < 12; i++) {
      const v = this.tween(`bar${i * 2}`, voice === 'absent' ? 0 : sound[i * 2]!, 60);
      pen.line(53 + i * 5, 29 - 1.5 - 9 * v, 53 + i * 5, 29 + 1.5 + 9 * v, 2.4, PALE, 0.55 + 0.45 * v);
    }
  }

  // -- helpers ---------------------------------------------------------------------------------------------------

  /** A number that follows its target. */
  private tween(name: string, to: number, ms = 220) {
    const from = this.shown.get(name) ?? to;
    const v = Math.abs(to - from) < 1e-4 ? to : lerp(from, to, 1 - Math.exp(-this.dt / ms));
    this.shown.set(name, v);
    return v;
  }

  /** The visor hangs on the head like a real one: it follows with a little delay. */
  private float(dt: number) {
    const { drift: d, layout: l, app } = this;
    const head = app.vision.face?.head;
    const there = head && get().camera === 'live' && this.face.presence > 0;
    const x = there ? clamp(head.x * 70 + head.yaw * 0.32, -17, 17) * l.k : 0;
    const y = there ? clamp(-head.y * 60 - head.pitch * 0.32, -13, 13) * l.k : 0;
    const s = Math.min(dt, 40) / 1000;
    const pull = 46;
    const drag = 11.5;
    d.vx += ((x - d.x) * pull - d.vx * drag) * s;
    d.vy += ((y - d.y) * pull - d.vy * drag) * s;
    d.x += d.vx * s;
    d.y += d.vy * s;
    this.pen.shift(d.x, d.y);
  }

  private icon(name: Icon, x: number, y: number, size: number, colour: Colour, alpha: number, width: number) {
    const { pen } = this;
    const s = size / 24;
    // Many short lines: a glow around each would add up to a white blot.
    const { glow } = pen;
    pen.glow = 0;
    for (const line of ICONS[name])
      for (let i = 0; i + 3 < line.length; i += 2)
        pen.line(
          x + (line[i]! - 12) * s,
          y + (line[i + 1]! - (name === 'helm' ? 14 : 12)) * s,
          x + (line[i + 2]! - 12) * s,
          y + (line[i + 3]! - (name === 'helm' ? 14 : 12)) * s,
          width,
          colour,
          alpha,
        );
    pen.glow = glow;
  }

  private gauge(x: number, y: number, r: number, share: number, k: number, colour: Colour = PALE) {
    const { pen } = this;
    const v = clamp(share);
    pen.arc(x, y, r, START, START + SWEEP, 8 * k, BLUE, 0.22, 44, 0.72);
    if (v > 0.004) pen.arc(x, y, r, START, START + SWEEP * v, 8 * k, colour, 0.95, 44 * v, 0.72);
    pen.arc(x, y, r + 10 * k, START, START + SWEEP, 5 * k, PALE, 0.55, 45, 0.13);
    pen.circle(x, y, r - 8 * k, 1.1 * k, PALE, 0.5);
    pen.arc(x, y, r + 15 * k, START + 0.25, START + 1.5, 1.2 * k, BLUE, 0.9);
    pen.arc(x, y, r + 15 * k, START + SWEEP - 1.25, START + SWEEP - 0.1, 2.6 * k, PALE, 0.85);
    const a = START + SWEEP * v;
    pen.line(
      x + Math.cos(a) * (r - 7 * k),
      y + Math.sin(a) * (r - 7 * k),
      x + Math.cos(a) * (r + 13 * k),
      y + Math.sin(a) * (r + 13 * k),
      2.2 * k,
      WHITE,
      1,
    );
  }

  /** Behind the text of the element lab, hands pass as behind smoked glass. */
  private shade(l: Layout) {
    const { place, quiet } = useLab.getState();
    const on = this.tween('shade', get().mode === 'elements' && place && !quiet ? 1 : 0, 130);
    if (on < 0.01) return;
    const { pen } = this;
    const { w, h } = l;
    // The texts are parts of the page and grow like it.
    const z = Math.max(1, l.k);
    const text = Math.min(300 * z, w * 0.25) + 26 * z;
    const soft = 100 * z;
    pen.bent = pen.depth = pen.glow = 0;
    pen.alpha = pen.drawn = 1;
    for (const [edge, x, d] of [
      [0, l.open.x0 + text, 1],
      [w, l.open.x1 - text - 6, -1],
    ] as const) {
      pen.pane(edge, 0, x, 0, x, h, edge, h, NIGHT, 0.93 * on);
      pen.pane(x, 0, x + d * soft, 0, x + d * soft, h, x, h, NIGHT, 0.93 * on, 1, 0, 0, 1);
    }
  }

  /** Brackets around the instrument under the mouse, which explains itself on a click. */
  private asked(l: Layout) {
    const id = this.hot.startsWith('about ') ? this.hot.slice(6) : (get().note?.id ?? '');
    const on = this.tween('asked', id ? 1 : 0, 60);
    if (id) this.area = id;
    if (on < 0.03) return;
    const { mode, panel, camera } = get();
    const found = areas(l, mode, panel, camera === 'live').find((a) => a[0] === this.area);
    if (!found) return;
    const { pen } = this;
    const { k } = l;
    const [, x0, y0, x1, y1] = found;
    pen.depth = 0.6;
    pen.glow = 0.7;
    const c = 11 * k;
    const o = (1 - on) * 8 * k;
    for (const [x, y, sx, sy] of [
      [x0 - o, y0 - o, 1, 1],
      [x1 + o, y0 - o, -1, 1],
      [x0 - o, y1 + o, 1, -1],
      [x1 + o, y1 + o, -1, -1],
    ] as const) {
      pen.line(x, y, x + sx * c, y, 1.8 * k, WHITE, on);
      pen.line(x, y, x, y + sy * c, 1.8 * k, WHITE, on);
    }
  }

  // -- the frame ---------------------------------------------------------------------------------------------------

  private frame(l: Layout) {
    const { k } = l;
    this.band(l, l.top, 1, this.wing, l.brow, 18 * k);
    this.band(l, l.bottom, -1, this.foot, l.chin, 15 * k);
    const { pen } = this;
    pen.glow = 0.5;
    // Rails along the sides.
    const y0 = l.top + this.wing + 16 * k;
    const y1 = l.bottom - this.foot - 16 * k;
    for (const s of [1, -1]) {
      const x = (s > 0 ? l.left : l.right) + s * 3 * k;
      pen.line(x, y0, x, y1, 1.2 * k, BLUE, 0.7);
      pen.line(x, y0, x, y0 + 34 * k, 3 * k, PALE, 0.8);
      pen.line(x, y1, x, y1 - 34 * k, 3 * k, PALE, 0.8);
    }
  }

  /** The upper or lower part of the frame: two wings, joined in the middle. `d` is the way towards the picture. */
  private band(l: Layout, edge: number, d: number, wing: number, brow: number, notch: number) {
    const { pen } = this;
    const { k, cx, inner } = l;
    const high = Math.max(wing, brow + 2 * k);
    const y = (v: number) => edge + d * v;
    pen.glow = 0.7;
    for (const s of [-1, 1]) {
      const out = s > 0 ? l.right : l.left;
      const x2 = cx + s * inner;
      const x3 = cx + s * (inner - 58 * k);
      const x4 = cx + s * 146 * k;
      const x5 = cx + s * 122 * k;
      const glass = (xa: number, ha: number, xb: number, hb: number) => {
        pen.pane(xa, y(0), xb, y(0), xb, y(hb), xa, y(ha), GLASS, 0.86, 1, 1, 0.72, 0.72);
        pen.pane(xa, y(0), xb, y(0), xb, y(hb), xa, y(ha), BLUE, 0.13, 0, 0, 1, 1);
      };
      glass(cx, brow + notch, x5, brow + notch);
      glass(x5, brow + notch, x4, brow);
      glass(x4, brow, x3, brow);
      glass(x3, brow, x2, high);
      glass(x2, high, out, high);

      // The bright edge, a finer one inside, and marks where the wing begins.
      pen.line(x5, y(brow + notch), x4, y(brow), 1.8 * k, PALE, 0.95);
      pen.line(x4, y(brow), x3, y(brow), 1.8 * k, PALE, 0.95);
      pen.line(x3, y(brow), x2, y(high), 1.8 * k, PALE, 0.95);
      pen.line(x2, y(high), out - s * 4 * k, y(high), 1.8 * k, PALE, 0.95);
      pen.line(cx, y(brow + notch), x5, y(brow + notch), 1.8 * k, PALE, 0.95);
      pen.line(x4, y(brow - 6 * k), x3 - s * 2 * k, y(brow - 6 * k), 1 * k, BLUE, 0.75);
      pen.line(x3 - s * 2 * k, y(brow - 6 * k), x2 + s * 4 * k, y(high - 6 * k), 1 * k, BLUE, 0.75);
      const t = (f: number) => [lerp(x3, x2, f), y(lerp(brow, high, f) + 5 * k)] as const;
      const [ax, ay] = t(0.2);
      const [bx, by] = t(0.78);
      if (high > brow + 20 * k) pen.line(ax, ay, bx, by, 4 * k, WHITE, 0.9);
      pen.line(
        x2 + s * 10 * k,
        y(high - 6 * k),
        out - s * 10 * k,
        y(high - 6 * k),
        5 * k,
        PALE,
        0.5,
        62,
        0.1,
      );
      pen.line(out - s * 6 * k, y(high + 6 * k), out - s * 92 * k, y(high + 6 * k), 3.4 * k, BLUE, 0.95);
      pen.line(
        out - s * 98 * k,
        y(high + 6 * k),
        out - s * 126 * k,
        y(high + 6 * k),
        3.4 * k,
        BLUE,
        0.6,
        5,
        0.55,
      );
      pen.line(out, y(2 * k), out, y(high - 4 * k), 1.2 * k, BLUE, 0.7);
      pen.line(cx, y(0), out, y(0), 1.2 * k, BLUE, 0.6);
    }
  }

  // -- top ----------------------------------------------------------------------------------------------------------

  private clock(l: Layout) {
    const { pen } = this;
    const { k, cx, top } = l;
    const d = new Date();
    pen.glow = 0.9;
    const time = `${two(d.getHours())}:${two(d.getMinutes())}`;
    const w = pen.text(time, cx, top + 42 * k, 39 * k, WHITE, 1, 'center', 'thin');
    pen.text(two(d.getSeconds()), cx + w / 2 + 8 * k, top + 42 * k, 14 * k, PALE, 0.9);
    pen.glow = 0.4;
    pen.text(
      d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }),
      cx,
      top + 63 * k,
      12.5 * k,
      PALE,
      0.92,
      'center',
    );
    // One minute from left to right.
    const s = (d.getSeconds() + d.getMilliseconds() / 1000) / 60;
    const y = top + l.brow + 18 * k + 5 * k;
    pen.line(cx - 122 * k, y, cx + 122 * k, y, 3 * k, BLUE, 0.45, 60, 0.5);
    if (s > 0.01) pen.line(cx - 122 * k, y, cx + (-122 + 244 * s) * k, y, 3 * k, WHITE, 0.95, 60 * s, 0.5);
  }

  private processor(l: Layout) {
    const { pen, machine: m } = this;
    const { k, left, top } = l;
    const cores = m?.cores ?? [];
    const load = this.tween('cpu', cores.length ? cores.reduce((a, b) => a + b, 0) / cores.length : 0, 260);
    const x = left + 84 * k;
    const y = top + 70 * k;
    pen.glow = 0.6;
    this.gauge(x, y, 38 * k, load, k, load > 0.85 ? AMBER : PALE);
    pen.text('CPU', x, y - 9 * k, 11.5 * k, PALE, 0.95, 'center');
    pen.text(m ? String(Math.round(load * 100)) : '–', x, y + 14 * k, 25 * k, WHITE, 1, 'center', 'wide');

    const x0 = left + 160 * k;
    pen.text(cores.length ? `${cores.length} cores` : 'Processor', x0, top + 28 * k, 13 * k, PALE, 0.9);
    const n = Math.max(8, cores.length);
    const step = Math.min(14 * k, (204 * k) / n);
    for (let i = 0; i < n; i++) {
      const v = this.tween(`core${i}`, cores[i] ?? 0, 260);
      const bx = x0 + (i + 0.5) * step;
      pen.line(bx, top + 82 * k, bx, top + 38 * k, step * 0.62, BLUE, 0.24, 11, 0.7);
      if (v > 0.02)
        pen.line(
          bx,
          top + 82 * k,
          bx,
          top + (82 - 44 * v) * k,
          step * 0.62,
          v > 0.9 ? AMBER : PALE,
          0.95,
          11 * v,
          0.7,
        );
    }
    const card = m?.card;
    const gy = top + 110 * k;
    if (card) {
      const g = this.tween('gpu', card.load, 260);
      pen.text('Graphics', x0, gy, 13 * k, PALE, 0.9);
      this.bar(x0 + 66 * k, gy - 4.5 * k, 92 * k, g, k);
      pen.text(`${Math.round(g * 100)} %`, x0 + 196 * k, gy, 13 * k, WHITE, 1, 'right');
      pen.text(`${card.heat} °C`, x0 + 246 * k, gy, 13 * k, card.heat > 82 ? AMBER : WHITE, 1, 'right');
    }
  }

  private bar(x: number, y: number, w: number, share: number, k: number, colour: Colour = PALE) {
    const v = clamp(share);
    this.pen.line(x, y, x + w, y, 7 * k, BLUE, 0.25, 18, 0.7);
    if (v > 0.01) this.pen.line(x, y, x + w * v, y, 7 * k, colour, 0.95, 18 * v, 0.7);
  }

  private memory(l: Layout) {
    const { pen, machine: m } = this;
    const { k, right, top } = l;
    const share = this.tween('ram', m ? m.used / m.total : 0, 260);
    const x = right - 84 * k;
    const y = top + 70 * k;
    pen.glow = 0.6;
    this.gauge(x, y, 38 * k, share, k, share > 0.92 ? AMBER : PALE);
    pen.text('RAM', x, y - 9 * k, 11.5 * k, PALE, 0.95, 'center');
    const gb = m ? (m.used / 2 ** 30).toFixed(1) : '–';
    pen.text(gb, x, y + 13 * k, 21 * k, WHITE, 1, 'center', 'wide');
    pen.text(
      m ? `of ${Math.round(m.total / 2 ** 30)} GB` : '',
      x,
      y + 47 * k,
      11.5 * k,
      PALE,
      0.95,
      'center',
    );

    const { power } = get();
    const xr = right - 160 * k;
    const by = top + 42 * k;
    if (power) {
      const v = this.tween('battery', power.percent / 100, 260);
      const low = v < 0.2 && !power.charging;
      const c = low ? RED : PALE;
      const w = 74 * k;
      const h = 15 * k;
      const x0 = xr - w - 5 * k;
      pen.line(x0, by - h, x0 + w, by - h, 1.6 * k, c, 0.95);
      pen.line(x0, by + h, x0 + w, by + h, 1.6 * k, c, 0.95);
      pen.line(x0, by - h, x0, by + h, 1.6 * k, c, 0.95);
      pen.line(x0 + w, by - h, x0 + w, by + h, 1.6 * k, c, 0.95);
      pen.line(x0 + w + 3.4 * k, by - 6 * k, x0 + w + 3.4 * k, by + 6 * k, 3.4 * k, c, 0.95);
      const inside = w - 8 * k;
      pen.line(x0 + 4 * k, by, x0 + 4 * k + inside, by, h * 1.5, BLUE, 0.22, 10, 0.84);
      pen.line(x0 + 4 * k, by, x0 + 4 * k + inside * v, by, h * 1.5, c, 0.85, 10 * v, 0.84);
      const tx = x0 - 13 * k;
      pen.text(`${power.percent} %`, tx, by + 1 * k, 22 * k, low ? RED : WHITE, 1, 'right', 'wide');
      pen.text(power.charging ? 'Plugged in' : 'On battery', tx, by + 17 * k, 12.5 * k, PALE, 0.9, 'right');
    } else pen.text('Mains power', xr, by + 5 * k, 14 * k, PALE, 0.9, 'right');

    const ny = top + 110 * k;
    const arrow = (ax: number, up: boolean) => {
      const s = up ? -1 : 1;
      pen.line(ax, ny - 4.5 * k - 5 * s * k, ax, ny - 4.5 * k + 5 * s * k, 1.6 * k, PALE, 0.95);
      pen.line(ax, ny - 4.5 * k + 5 * s * k, ax - 4 * k, ny - 4.5 * k + 1 * s * k, 1.6 * k, PALE, 0.95);
      pen.line(ax, ny - 4.5 * k + 5 * s * k, ax + 4 * k, ny - 4.5 * k + 1 * s * k, 1.6 * k, PALE, 0.95);
    };
    if (m) {
      pen.text(speed(m.up), xr, ny, 13 * k, WHITE, 1, 'right');
      arrow(xr - 72 * k, true);
      pen.text(speed(m.down), xr - 92 * k, ny, 13 * k, WHITE, 1, 'right');
      arrow(xr - 164 * k, false);
      pen.text('Network', xr - 182 * k, ny, 13 * k, PALE, 0.9, 'right');
    }
  }

  /** Where the head points, on a tape as in an aircraft. */
  private heading(l: Layout) {
    const { pen } = this;
    const { k, cx } = l;
    const head = this.app.vision.face?.head;
    const on = this.tween('heading on', head ? 1 : 0, 250);
    const yaw = this.tween('heading', head ? head.yaw : (this.shown.get('heading') ?? 0), 80);
    if (on < 0.03) return;
    const y = l.top + l.brow + 44 * k;
    const half = 150 * k;
    const step = 6.4 * k;
    pen.glow = 0.5;
    const from = Math.ceil((yaw - half / step) / 2.5) * 2.5;
    for (let a = from; a <= yaw + half / step; a += 2.5) {
      const px = cx + (a - yaw) * step;
      const fade = Math.max(0, 1 - Math.abs(px - cx) / half) ** 0.8 * on;
      const major = a % 15 === 0;
      const middle = a % 5 === 0;
      pen.line(px, y, px, y + (major ? 11 : middle ? 7 : 4) * k, 1.3 * k, PALE, (major ? 0.95 : 0.6) * fade);
      if (major) pen.text(`${Math.abs(a)}`, px, y + 24 * k, 12 * k, WHITE, 0.85 * fade, 'center');
    }
    pen.line(cx, y - 2 * k, cx - 5 * k, y - 9 * k, 1.8 * k, WHITE, on);
    pen.line(cx, y - 2 * k, cx + 5 * k, y - 9 * k, 1.8 * k, WHITE, on);
  }

  // -- the left column ------------------------------------------------------------------------------------------------

  /** How far the head is tilted, on the rail like an altimeter. */
  private pitch(l: Layout) {
    const { pen } = this;
    const { k } = l;
    const head = get().camera === 'live' ? this.app.vision.face?.head : null;
    const v = this.tween('pitch', head?.pitch ?? 0, 90);
    const on = this.tween('pitch on', head ? 1 : 0.35, 250);
    const x = l.left + 3 * k;
    const y0 = l.columnTop + 24 * k;
    const y1 = l.columnBottom - 24 * k;
    const mid = (y0 + y1) / 2;
    const step = 6 * k;
    pen.glow = 0.4;
    const reach = (y1 - y0) / 2 / step;
    for (let a = Math.ceil((v - reach) / 2) * 2; a <= v + reach; a += 2) {
      const y = mid - (a - v) * step;
      const major = a % 10 === 0;
      const edge = Math.min(1, (reach - Math.abs(a - v)) / 5) * on;
      pen.line(x, y, x + (major ? 13 : 6) * k, y, 1.2 * k, PALE, (major ? 0.95 : 0.5) * edge);
      if (major) pen.text(`${Math.abs(a)}`, x + 17 * k, y + 4 * k, 10.5 * k, PALE, 0.7 * edge);
    }
    if (head) {
      pen.line(x + 20 * k, mid, x + 27 * k, mid - 5 * k, 1.8 * k, WHITE, 1);
      pen.line(x + 20 * k, mid, x + 27 * k, mid + 5 * k, 1.8 * k, WHITE, 1);
    }
  }

  /** The world right now: where it is day, and where your clock belongs. */
  private world(l: Layout) {
    const { pen } = this;
    const { k } = l;
    const x0 = l.left + 44 * k;
    const y0 = l.columnTop;
    const w = 206 * k;
    const s = w / 360;
    const north = 84;
    const h = (north + 58) * s;
    const now = new Date();
    const sun = sunAt(now);
    const px = (lon: number) => x0 + (lon + 180) * s;
    const py = (lat: number) => y0 + (north - clamp(lat, -58, north)) * s;
    pen.glow = 0;
    pen.pane(x0, y0, x0 + w, y0, x0 + w, y0 + h, x0, y0 + h, GLASS, 0.5);
    // The lit half.
    for (let lon = -180; lon < 180; lon += 10) {
      const a = py(border(lon, sun));
      const b = py(border(lon + 10, sun));
      const day = sun.lat > 0 ? y0 : y0 + h;
      if (sun.lat > 0) pen.pane(px(lon), day, px(lon + 10), day, px(lon + 10), b, px(lon), a, BLUE, 0.3);
      else pen.pane(px(lon), a, px(lon + 10), b, px(lon + 10), day, px(lon), day, BLUE, 0.3);
    }
    pen.glow = 0.25;
    for (const line of COAST) {
      for (let i = 0; i + 3 < line.length; i += 2) {
        const lon = line[i]!;
        const lat = line[i + 1]!;
        // Islands on the date line have one shore at each edge of the map.
        if (Math.abs(line[i + 2]! - lon) > 180) continue;
        const lit = clamp(height(lon, lat, sun) * 5 + 0.5);
        pen.line(px(lon), py(lat), px(line[i + 2]!), py(line[i + 3]!), 1.1 * k, PALE, 0.42 + 0.55 * lit);
      }
    }
    // The meridian of your own clock.
    const zone = -now.getTimezoneOffset() / 60;
    const mx = px(clamp(zone * 15, -180, 180));
    pen.glow = 0.7;
    pen.line(mx, y0 - 5 * k, mx, y0 + h, 1.3 * k, WHITE, 0.9, 22, 0.55);
    pen.line(mx - 4 * k, y0 - 9 * k, mx + 4 * k, y0 - 9 * k, 3 * k, WHITE, 0.95);
    pen.circle(px(sun.lon), py(sun.lat), 3.4 * k, 1.6 * k, AMBER, 1);
    pen.dot(px(sun.lon), py(sun.lat), 1.6 * k, AMBER, 1);
    pen.glow = 0.4;
    pen.line(x0, y0 + h + 4 * k, x0 + w, y0 + h + 4 * k, 1.2 * k, PALE, 0.8);
    const sign = zone < 0 ? '−' : '+';
    const minutes = Math.round((Math.abs(zone) % 1) * 60);
    pen.text('Daylight', x0, y0 + h + 20 * k, 13 * k, PALE, 0.9);
    pen.text(
      `You: UTC ${sign}${Math.floor(Math.abs(zone))}${minutes ? `:${two(minutes)}` : ''}`,
      x0 + w,
      y0 + h + 20 * k,
      13 * k,
      WHITE,
      0.95,
      'right',
    );
  }

  private camera(l: Layout) {
    const { pen, app } = this;
    const { k } = l;
    const { meters } = app.vision;
    const live = get().camera === 'live';
    const fps = this.tween('camera', live ? meters.capture.rate(this.time) : 0, 400);
    const x = l.left + 88 * k;
    const y = l.columnTop + 172 * k;
    const x1 = l.left + 250 * k;
    pen.glow = 0;
    pen.pane(x, y - 39 * k, x1, y - 39 * k, x1, y + 39 * k, x, y + 39 * k, GLASS, 0.7, 0.5, 1, 1, 0.5);
    pen.pane(x, y - 39 * k, x1, y - 39 * k, x1, y + 39 * k, x, y + 39 * k, BLUE, 0.16, 0, 1, 1, 0);
    pen.glow = 0.55;
    pen.line(x + 34 * k, y - 39 * k, x1, y - 39 * k, 1.2 * k, PALE, 0.85);
    pen.line(x + 34 * k, y + 39 * k, x1 - 12 * k, y + 39 * k, 1.2 * k, PALE, 0.85);
    pen.line(x1, y - 39 * k, x1, y + 27 * k, 1.2 * k, PALE, 0.85);
    pen.line(x1, y + 27 * k, x1 - 12 * k, y + 39 * k, 1.2 * k, PALE, 0.85);
    this.gauge(x, y, 31 * k, fps / 60, k);
    pen.text(live ? String(Math.round(fps)) : '–', x, y + 4 * k, 22 * k, WHITE, 1, 'center', 'wide');
    pen.text('fps', x, y + 17 * k, 11 * k, PALE, 0.95, 'center');
    const ms = (v: number) => (live && v ? `${Math.round(v)} ms` : '–');
    const rows: [string, string][] = [
      ['Camera', live ? 'on' : 'off'],
      ['Delay', ms(app.delay)],
      ['Hands', ms(meters.hands.quantile(0.5))],
      ['Screen', `${Math.round(app.pace.rate)} fps`],
    ];
    rows.forEach(([name, value], i) => {
      const at = y + (-22 + i * 17.6) * k;
      pen.text(name, x + 56 * k, at, 12.5 * k, PALE, 0.88);
      pen.text(value, x1 - 10 * k, at, 12.5 * k, WHITE, 1, 'right');
    });
  }

  /** What the camera recognises. */
  private view(l: Layout) {
    const { pen, sight, app } = this;
    const { k } = l;
    const x = l.left + 44 * k;
    const y = l.columnTop + 250 * k;
    const room = Math.floor((l.columnBottom - y - 26 * k) / (21 * k));
    if (room < 1) return;
    pen.glow = 0.4;
    pen.text('In view', x, y, 13 * k, PALE, 0.9);
    pen.line(x + 52 * k, y - 4 * k, x + 206 * k, y - 4 * k, 1 * k, BLUE, 0.8);
    const live = get().camera === 'live';
    const rows: [string, string, Colour][] = [];
    if (live && app.vision.face?.head) rows.push(['Face', '478 points', PALE]);
    for (const side of ['left', 'right'] as const) {
      const v = app.views[side];
      if (v.live)
        rows.push([
          side === 'left' ? 'Left hand' : 'Right hand',
          `${Math.round(v.live.seen.score * 100)} %`,
          PALE,
        ]);
    }
    for (const t of sight.targets)
      if (t.alpha > 0.4)
        rows.push([t.name[0]!.toUpperCase() + t.name.slice(1), `${Math.round(t.score * 100)} %`, AMBER]);
    if (!rows.length) rows.push([live ? 'Nobody yet' : 'Camera off', '', BLUE]);
    rows.slice(0, room).forEach(([name, value, colour], i) => {
      const at = y + (22 + i * 21) * k;
      pen.line(x, at - 4.5 * k, x + 7 * k, at - 4.5 * k, 7 * k, colour, 0.95);
      pen.text(name, x + 15 * k, at, 13.5 * k, WHITE, 0.95);
      pen.text(value, x + 206 * k, at, 13 * k, PALE, 0.9, 'right');
    });
  }

  // -- the right column -----------------------------------------------------------------------------------------------

  private views(l: Layout) {
    const { pen, time } = this;
    const { k } = l;
    const { named } = this.places;
    const { mode } = get();
    VIEWS.forEach(([id, label], i) => {
      const { x, y } = this.places.views[i]!;
      const on = this.tween(`view ${id}`, mode === id ? 1 : 0, 110);
      const hot = this.tween(`hot ${id}`, this.hot === id ? 1 : 0, 70);
      const lit = Math.max(on, hot * 0.6);
      if (named > 0.02) {
        const base = pen.alpha;
        pen.alpha = base * named;
        const x0 = x - (128 + 12 * lit) * k * named;
        const x1 = x - 14 * k;
        const h = 15.5 * k;
        pen.glow = 0;
        pen.pane(x0, y - h, x1, y - h, x1, y + h, x0 + 13 * k, y + h, GLASS, 0.72);
        pen.pane(
          x0,
          y - h,
          x1,
          y - h,
          x1,
          y + h,
          x0 + 13 * k,
          y + h,
          BLUE,
          0.2 + 0.5 * lit,
          0.45,
          1,
          1,
          0.45,
        );
        pen.glow = 0.5 + 0.4 * lit;
        pen.line(x0, y - h, x1, y - h, 1.3 * k, PALE, 0.6 + 0.4 * lit);
        pen.line(x0 + 13 * k, y + h, x1, y + h, 1.3 * k, PALE, 0.6 + 0.4 * lit);
        pen.line(x0, y - h, x0 + 13 * k, y + h, 1.3 * k, PALE, 0.6 + 0.4 * lit);
        pen.line(x0 + 1 * k, y - h - 4 * k, x0 + 30 * k, y - h - 4 * k, 2.6 * k, BLUE, 0.5 + 0.5 * lit);
        pen.text(label, x - 34 * k, y + 5 * k, 15.5 * k, WHITE, 0.82 + 0.18 * lit, 'right');
        pen.alpha = base;
      }
      pen.glow = 0.6 + 0.3 * lit;
      pen.dot(x, y, 22 * k, NIGHT, 0.8);
      pen.circle(x, y, 23 * k, 1.7 * k, PALE, 0.95);
      pen.circle(x, y, 18.6 * k, 4 * k, BLUE, 0.5 + 0.5 * lit, 30, 0.5, (time / 5200) * (i % 2 ? -1 : 1));
      pen.circle(x, y, 15.4 * k, 1.1 * k, PALE, 0.6);
      this.icon(id as Icon, x, y, 19 * k, WHITE, 0.85 + 0.15 * lit, 1.35 * k);
      if (lit > 0.02) {
        const t = time / 900;
        pen.arc(x, y, 28 * k, t, t + 1.9 * lit, 3.2 * k, WHITE, 0.95 * lit);
        pen.arc(x, y, 28 * k, t + Math.PI, t + Math.PI + 1.9 * lit, 3.2 * k, WHITE, 0.95 * lit);
      } else pen.arc(x, y, 28 * k, 2.5, 3.7, 1.6 * k, BLUE, 0.9);
      // On the lab's narrow column the name appears next to the dial.
      if (hot > 0.05 && named < 0.5) this.tag(label, x - 38 * k, y + 5 * k, hot, 'right');
    });
  }

  /** A name on glass, next to a control. */
  private tag(s: string, x: number, y: number, on: number, align: 'right' | 'center') {
    const { pen, layout: l } = this;
    const { k } = l;
    const size = 14 * k;
    const w = pen.measure(s, size);
    const x0 = (align === 'right' ? x - w : x - w / 2) - 9 * k;
    const x1 = x0 + w + 18 * k;
    pen.glow = 0;
    pen.pane(x0, y - 17 * k, x1, y - 17 * k, x1, y + 8 * k, x0, y + 8 * k, NIGHT, 0.92 * on);
    pen.glow = 0.4;
    pen.line(x0, y + 8 * k, x1, y + 8 * k, 1.4 * k, PALE, 0.9 * on);
    pen.text(s, x0 + 9 * k, y, size, WHITE, on);
  }

  private finishes(l: Layout) {
    if (!l.finishes.length) return;
    const { pen } = this;
    const { k } = l;
    const { finish, worn } = get().settings;
    const hot = FINISH_NAMES.find((n) => this.hot === `finish ${n}`);
    const name = FINISHES[hot ?? finish].label;
    const first = l.finishes[0]!;
    pen.glow = 0.4;
    pen.text(hot || worn ? name : 'Armour off', first.x - 13 * k, first.y - 29 * k, 13.5 * k, WHITE, 0.95);
    pen.line(first.x - 13 * k, first.y - 22 * k, first.x + 127 * k, first.y - 22 * k, 1 * k, BLUE, 0.8);
    FINISH_NAMES.forEach((id, i) => {
      const p = l.finishes[i]!;
      const on = this.tween(`finish ${id}`, finish === id && worn ? 1 : 0, 110);
      const over = this.tween(`hot finish ${id}`, hot === id ? 1 : 0, 70);
      const big = 1 + 0.14 * Math.max(on, over);
      const w = 9 * k * big;
      const up = 13 * k * big;
      const down = 19 * k * big;
      const [a, b] = FINISHES[id].swatch;
      pen.pane(p.x, p.y - up, p.x, p.y - up, p.x, p.y + down, p.x - w, p.y, hex(a), 1);
      pen.pane(p.x, p.y - up, p.x + w, p.y, p.x, p.y + down, p.x, p.y + down, hex(b), 1);
      const o = 4.5 * k;
      const c = on > 0.5 ? WHITE : PALE;
      const alpha = Math.max(0.35, on, over);
      const width = (1.1 + on) * k;
      pen.line(p.x, p.y - up - o * 1.4, p.x + w + o, p.y, width, c, alpha);
      pen.line(p.x + w + o, p.y, p.x, p.y + down + o * 1.6, width, c, alpha);
      pen.line(p.x, p.y + down + o * 1.6, p.x - w - o, p.y, width, c, alpha);
      pen.line(p.x - w - o, p.y, p.x, p.y - up - o * 1.4, width, c, alpha);
    });
  }

  /** How far away head and hands are, on the right rail. */
  private depths(l: Layout) {
    const { pen, app } = this;
    const { k } = l;
    const on = this.tween('depths', get().mode === 'elements' ? 0 : 1, 140);
    if (on < 0.02) return;
    const x = l.right - 3 * k;
    const y0 = l.columnTop + 24 * k;
    const y1 = l.columnBottom - 24 * k;
    const near = 0.2;
    const far = 1.2;
    const at = (m: number) => y1 - ((clamp(m, near, far) - near) / (far - near)) * (y1 - y0);
    pen.glow = 0.4;
    for (let cm = 20; cm <= 120; cm += 5) {
      const y = at(cm / 100);
      const major = cm % 20 === 0;
      pen.line(x, y, x - (major ? 12 : 6) * k, y, 1.2 * k, PALE, (major ? 0.9 : 0.45) * on);
    }
    const marks: { letter: string; y: number; at: number; alpha: number; colour: Colour }[] = [];
    const mark = (letter: string, metres: number, there: boolean, colour: Colour) => {
      const alpha = this.tween(`depth ${letter} on`, there ? 1 : 0, 150) * on;
      const m = this.tween(
        `depth ${letter}`,
        there ? metres : (this.shown.get(`depth ${letter}`) ?? 0.6),
        90,
      );
      if (alpha > 0.02) marks.push({ letter, y: at(m), at: at(m), alpha, colour });
    };
    const head = get().camera === 'live' ? app.vision.face?.head : null;
    mark('H', head ? Math.hypot(head.x, head.y, head.z) : 0, !!head, PALE);
    mark('L', app.views.left.distance, !!app.views.left.live, WHITE);
    mark('R', app.views.right.distance, !!app.views.right.live, WHITE);
    // Letters make room for each other.
    marks.sort((p, q) => p.y - q.y);
    const gap = 14 * k;
    for (let i = 1; i < marks.length; i++) {
      const lack = gap - (marks[i]!.at - marks[i - 1]!.at);
      if (lack <= 0) continue;
      marks[i - 1]!.at -= lack / 2;
      marks[i]!.at += lack / 2;
    }
    for (const { letter, y, at: ly, alpha, colour } of marks) {
      pen.line(x - 14 * k, y, x - 20 * k, y - 5 * k, 1.8 * k, colour, alpha);
      pen.line(x - 14 * k, y, x - 20 * k, y + 5 * k, 1.8 * k, colour, alpha);
      pen.text(letter, x - 29 * k, ly + 4.4 * k, 12.5 * k, colour, alpha, 'center');
    }
  }

  // -- controls next to the clock --------------------------------------------------------------------------------------

  private tools(l: Layout) {
    const { pen } = this;
    const { k } = l;
    const s = get();
    const state: Record<ToolName, { on: boolean; icon: Icon; label: string; there: boolean }> = {
      voice: {
        on: s.settings.voice && s.voice !== 'absent',
        icon: s.settings.voice && s.voice !== 'absent' ? 'mic' : 'mic-off',
        label: s.settings.voice ? 'Stop listening' : 'Listen to me',
        there: s.voice !== 'absent',
      },
      camera: {
        on: s.camera === 'live',
        icon: s.camera === 'live' ? 'camera' : 'camera-off',
        label: s.camera === 'live' ? 'Turn the camera off' : 'Turn the camera on',
        there: true,
      },
      help: { on: s.panel === 'help', icon: 'help', label: 'Gestures and commands', there: true },
      settings: { on: s.panel === 'settings', icon: 'settings', label: 'Settings', there: true },
      mini: { on: false, icon: 'mini', label: 'Small window', there: s.hosted },
    };
    TOOLS.forEach((name, i) => {
      const t = state[name];
      const { x, y } = l.tools[i]!;
      const hot = this.tween(`hot ${name}`, this.hot === name ? 1 : 0, 70);
      const on = this.tween(`tool ${name}`, t.on ? 1 : 0, 110);
      const a = t.there ? 1 : 0.28;
      pen.glow = 0.5 + 0.5 * hot;
      pen.circle(x, y, 17.5 * k, 1.4 * k, PALE, (0.6 + 0.4 * Math.max(on, hot)) * a);
      if (on > 0.02)
        pen.arc(x, y, 21.5 * k, Math.PI * 0.2, Math.PI * (0.2 + 0.6 * on), 2.6 * k, WHITE, 0.95 * a);
      if (hot > 0.02) pen.circle(x, y, 21.5 * k, 3 * k, BLUE, hot, 24, 0.5, this.time / 1500);
      this.icon(t.icon, x, y, 17 * k, t.on || hot > 0.5 ? WHITE : PALE, (0.75 + 0.25 * on) * a, 1.45 * k);
    });
    // Names go on top of everything else in the bar.
    TOOLS.forEach((name, i) => {
      const hot = this.shown.get(`hot ${name}`) ?? 0;
      if (hot > 0.04) this.tag(state[name].label, l.tools[i]!.x, l.tools[i]!.y + 48 * k, hot, 'center');
    });
  }

  // -- bottom ---------------------------------------------------------------------------------------------------------

  /** One instrument for each hand. */
  private hand(l: Layout, v: HandView) {
    const { pen, dt } = this;
    const { k } = l;
    const left = v.side === 'left';
    const d = left ? 1 : -1;
    const x = left ? l.left + 86 * k : l.right - 86 * k;
    const y = l.bottom - 76 * k;
    const on = this.tween(`${v.side} on`, v.live ? 1 : 0, 140);
    const bend = this.bend[v.side];
    const e = 1 - Math.exp(-dt / 70);
    for (let f = 0; f < 5; f++) bend[f] = lerp(bend[f]!, v.live && v.features ? v.features.curl[f]! : 1, e);
    pen.glow = 0.55;

    // Fingers from the little one outside to the thumb inside. A full arc is a straight finger.
    const from = Math.PI / 2;
    const turn = (f: number) => (left ? from + SWEEP * f : from - SWEEP * f);
    for (let f = 0; f < 5; f++) {
      const r = (57 - (4 - f) * 8.6) * k;
      pen.arc(x, y, r, turn(0), turn(1), 5.4 * k, BLUE, 0.13 + 0.13 * on, 40, 0.74);
      const straight = clamp(1 - bend[f]!);
      if (on > 0.02) {
        const s = Math.max(0.02, straight);
        pen.arc(x, y, r, turn(0), turn(s), 5.4 * k, f % 2 ? WHITE : PALE, 0.96 * on, 40 * s, 0.74);
      }
      pen.text(
        FINGER_NAMES[f]![0]!,
        x + d * 6 * k,
        y + r + 3.6 * k,
        10.5 * k,
        PALE,
        0.4 + 0.5 * on,
        left ? 'left' : 'right',
      );
    }
    // Around them the charge of the palm light.
    const charge = this.sight.charge[v.side];
    pen.circle(x, y, 65 * k, 1.1 * k, PALE, 0.35 + 0.3 * on);
    pen.arc(x, y, 65 * k, turn(0.02), turn(0.24), 3 * k, BLUE, 0.4 + 0.5 * on);
    if (charge > 0.01) pen.arc(x, y, 65 * k, turn(0), turn(charge), 3.4 * k, WHITE, on);

    // How the palm is turned: a level that rolls with the hand and shifts as it tilts.
    pen.circle(x, y, 15.5 * k, 1.1 * k, PALE, 0.3 + 0.4 * on);
    if (on > 0.02) {
      const m = v.rig.kin.frames;
      const roll = Math.atan2(-m[1]!, m[4]!);
      const tilt = clamp(Math.asin(clamp(m[7]!, -1, 1)) / 1.2, -1, 1);
      const r = 15.5 * k;
      const o = tilt * r * 0.8;
      const half = Math.sqrt(Math.max(0, r * r - o * o));
      const c = Math.cos(roll);
      const s = Math.sin(roll);
      const at = (px: number, py: number) => [x + px * c - py * s, y + px * s + py * c] as const;
      const [ax, ay] = at(-half, o);
      const [bx, by] = at(half, o);
      pen.line(ax, ay, bx, by, 1.8 * k, WHITE, 0.95 * on);
      const [tx, ty] = at(0, -r);
      const [ux, uy] = at(0, -r + 6 * k);
      pen.line(tx, ty, ux, uy, 1.8 * k, WHITE, 0.95 * on);
    }

    const tx = x + d * 86 * k;
    const align = left ? 'left' : 'right';
    const top = l.bottom - 116 * k;
    pen.glow = 0.4;
    pen.text(left ? 'Left hand' : 'Right hand', tx, top, 13.5 * k, PALE, 0.9, align);
    pen.glow = 0.7;
    pen.text(
      v.live ? (v.sign ?? '') : 'Not in view',
      tx,
      top + 27 * k,
      21 * k,
      WHITE,
      0.45 + 0.55 * on,
      align,
      'wide',
    );
    pen.glow = 0.4;
    if (on < 0.02 || !v.features) return;
    const rows: [string, string][] = [
      ['Distance', `${Math.round(v.distance * 100)} cm`],
      ['Pinch gap', `${(v.pinch * 100).toFixed(1)} cm`],
      ['Certainty', `${Math.round((v.live?.seen.score ?? 0) * 100)} %`],
    ];
    rows.forEach(([name, value], i) => {
      const at = top + (49 + i * 18) * k;
      pen.text(name, tx, at, 13 * k, PALE, 0.85 * on, align);
      pen.text(value, tx + d * 152 * k, at, 13 * k, WHITE, on, left ? 'right' : 'left');
    });
  }

  /** The mark of Knight. Its wings are the voice: yours while it listens, its own while it answers. */
  private voice(l: Layout) {
    const { pen, sound } = this;
    const { k, cx, bottom } = l;
    const { voice } = get();
    const busy =
      voice === 'listening' || voice === 'dictating' || voice === 'speaking' || voice === 'thinking';
    const lit = this.tween('voice', busy ? 1 : 0, 120);
    const y = bottom - 28 * k;
    pen.glow = 0.7 + 0.6 * lit;
    pen.dot(cx, y + 1 * k, 15 * k, BLUE, 0.16 + 0.2 * lit);
    this.icon('helm', cx, y, 32 * k, WHITE, 0.85 + 0.15 * lit, 1.9 * k);
    for (let i = 0; i < BARS; i++) {
      const level = sound[i]! * (voice === 'absent' ? 0 : 1);
      const v = this.tween(`bar${i}`, level, level > (this.shown.get(`bar${i}`) ?? 0) ? 25 : 110);
      const far = i / BARS;
      const h = (1.6 + (17 - 8 * far) * v) * k;
      for (const s of [-1, 1]) {
        const x = cx + s * (31 + i * 7.6) * k;
        pen.line(
          x,
          y - h,
          x,
          y + h,
          3 * k,
          v > 0.05 && lit > 0.5 ? WHITE : PALE,
          (0.35 + 0.6 * lit) * (1 - far * 0.45),
        );
      }
    }
  }
}
