// Where everything on the visor is, before the glass bends it. The drawing and the buttons of the page share this.

import type { Mode, NoteId, NoteSide, Panel } from '../app/store.ts';
import { clamp } from '../core/math.ts';
import { FINISH_NAMES, type FinishName } from '../render/finishes.ts';
import { bend } from './bend.ts';

export const VIEWS: readonly [Mode, string][] = [
  ['suit', 'Suit'],
  ['hologram', 'Hologram'],
  ['vision', 'Vision'],
  ['elements', 'Elements'],
];
export type ToolName = 'voice' | 'camera' | 'help' | 'settings' | 'mini';
/** Two on the left of the clock, three on the right. */
export const TOOLS: readonly ToolName[] = ['voice', 'camera', 'help', 'settings', 'mini'];

export interface Spot {
  x: number;
  y: number;
}

export interface Layout {
  w: number;
  h: number;
  /** Size of everything: 1 on a maximised full HD window. */
  k: number;
  cx: number;
  /** Outer edges of the frame. */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Heights of the frame at the sides and in the middle. */
  wing: number;
  foot: number;
  brow: number;
  chin: number;
  /** How far the wings reach towards the middle, measured from the middle. */
  inner: number;
  /** The columns next to the picture. */
  columnTop: number;
  columnBottom: number;
  views: Spot[];
  /** 1 with names next to the dials, 0 with dials only. */
  named: number;
  tools: Spot[];
  finishes: Spot[];
  /** What is free for the picture and for panels. */
  open: { x0: number; y0: number; x1: number; y1: number };
}

export function arrange(w: number, h: number, mode: Mode, panel: Panel = null): Layout {
  const k = clamp(Math.min(w / 1536, h / 786), 0.62, 1.7);
  const lab = mode === 'elements';
  const m = 12 * k;
  const cx = w / 2;
  const left = m;
  const right = w - m;
  const top = m * 0.8;
  const bottom = h - m * 0.8;
  const wing = (lab ? 62 : 136) * k;
  const foot = (lab ? 46 : 150) * k;
  const brow = 58 * k;
  const chin = 46 * k;
  const inner = Math.max(262 * k, w / 2 - 446 * k);
  const columnTop = top + wing + 30 * k;
  const columnBottom = bottom - foot - 22 * k;
  const dial = lab ? right - 34 * k : right - 74 * k;
  const step = Math.min(58 * k, (columnBottom - columnTop) / 6.4);
  const first = columnTop + 24 * k;
  const finishes = !lab && mode !== 'vision' && panel !== 'help';
  return {
    w,
    h,
    k,
    cx,
    left,
    right,
    top,
    bottom,
    wing,
    foot,
    brow,
    chin,
    inner,
    columnTop,
    columnBottom,
    named: lab ? 0 : 1,
    views: VIEWS.map((_, i) => ({ x: dial, y: first + i * step })),
    tools: TOOLS.map((_, i) => ({ x: cx + [-232, -184, 184, 232, 280][i]! * k, y: top + 30 * k })),
    finishes: finishes
      ? FINISH_NAMES.map((_, i) => ({ x: right - (178 - i * 38) * k, y: first + 4 * step + 34 * k }))
      : [],
    open: {
      x0: left + 26 * k,
      y0: top + wing,
      x1: right - (lab ? 72 : 240) * k,
      y1: bottom - foot,
    },
  };
}

/** The controls of the visor as rectangles in the window, for buttons that can be clicked, pointed at and read out. */
export function buttons(l: Layout) {
  const at = { x: 0, y: 0 };
  const box = (x: number, y: number, w: number, h: number) => {
    bend(x, y, l.w, l.h, at);
    return { left: at.x - w / 2, top: at.y - h / 2, width: w, height: h };
  };
  const { k } = l;
  return {
    views: l.views.map((p, i) => ({
      id: VIEWS[i]![0],
      label: VIEWS[i]![1],
      box: l.named ? box(p.x - 62 * k, p.y, 172 * k, 50 * k) : box(p.x, p.y, 50 * k, 50 * k),
    })),
    tools: l.tools.map((p, i) => ({ id: TOOLS[i]!, box: box(p.x, p.y, 44 * k, 44 * k) })),
    finishes: l.finishes.map((p, i) => ({
      id: FINISH_NAMES[i]! as FinishName,
      box: box(p.x, p.y, 38 * k, 52 * k),
    })),
  };
}

type Area = [id: NoteId, x0: number, y0: number, x1: number, y1: number, side: NoteSide];

/** The instruments that can be asked what they show, flat. */
export function areas(l: Layout, mode: Mode, panel: Panel, live: boolean): Area[] {
  const { k, cx, left, right, top, bottom, columnTop: y } = l;
  const all: Area[] = [
    ['clock', cx - 118 * k, top + 6 * k, cx + 142 * k, top + 74 * k, 'below'],
    ['voice', cx - 212 * k, bottom - 52 * k, cx + 212 * k, bottom - 6 * k, 'above'],
  ];
  if (mode === 'elements') return all;
  all.push(
    ['processor', left + 18 * k, top + 10 * k, left + 420 * k, top + 124 * k, 'below'],
    ['memory', right - 446 * k, top + 10 * k, right - 18 * k, top + 124 * k, 'below'],
    ['left', left + 14 * k, bottom - 142 * k, left + 344 * k, bottom - 8 * k, 'above'],
    ['right', right - 344 * k, bottom - 142 * k, right - 14 * k, bottom - 8 * k, 'above'],
    ['depth', right - 40 * k, y + 6 * k, right + 4 * k, l.columnBottom - 6 * k, 'left'],
  );
  if (live)
    all.push(['heading', cx - 150 * k, top + l.brow + 32 * k, cx + 150 * k, top + l.brow + 72 * k, 'below']);
  if (mode !== 'vision' && !panel) {
    all.push(
      ['pitch', left - 4 * k, y + 10 * k, left + 38 * k, l.columnBottom - 6 * k, 'right'],
      ['world', left + 42 * k, y - 10 * k, left + 254 * k, y + 106 * k, 'right'],
      ['camera', left + 42 * k, y + 124 * k, left + 254 * k, y + 220 * k, 'right'],
      ['view', left + 42 * k, y + 232 * k, left + 254 * k, Math.max(y + 300 * k, l.columnBottom), 'right'],
    );
  }
  return all;
}

/** The same as rectangles in the window. */
export function instruments(l: Layout, mode: Mode, panel: Panel, live: boolean) {
  const at = { x: 0, y: 0 };
  return areas(l, mode, panel, live).map(([id, x0, y0, x1, y1, side]) => {
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [x, y] of [
      [x0, y0],
      [x1, y0],
      [x0, y1],
      [x1, y1],
    ] as const) {
      bend(x, y, l.w, l.h, at);
      xs.push(at.x);
      ys.push(at.y);
    }
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { id, side, box: { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top } };
  });
}
