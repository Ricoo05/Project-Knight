// Writes down how well Knight runs on this computer: a line of numbers every half a minute, for the log file on this
// computer. No picture, no sound and no words. Without it, nobody can tell afterwards what went wrong.

import { hosted, toHost } from '../host/bridge.ts';
import type { Knight } from './knight.ts';
import { get, showing } from './store.ts';

const EVERY = 30_000;
/** Above this many milliseconds, a picture is one that somebody notices. */
const LATE = 25;

const SIDES = ['left', 'right'] as const;

export class Journal {
  private readonly knight: Knight;
  private readonly card: string;
  private since = 0;
  private last = 0;
  private pictures = 0;
  private late = 0;
  private worst = 0;
  private frames = 0;
  private missed = 0;
  /** Pictures with each hand, and how often it went away. */
  private readonly there = { left: 0, right: 0 };
  private readonly lost = { left: 0, right: 0 };
  private readonly was = { left: false, right: false };

  constructor(knight: Knight) {
    this.knight = knight;
    const gl = knight.stage.renderer.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.card = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  }

  tick(time: number) {
    const gap = time - this.last;
    this.last = time;
    // A window that was covered or minimised draws nothing. That is not a late picture.
    if (gap > 1000 || !this.since) {
      this.begin(time);
      return;
    }
    this.pictures++;
    if (gap > LATE) this.late++;
    this.worst = Math.max(this.worst, gap);
    for (const s of SIDES) {
      const on = !!this.knight.views[s].live;
      if (on) this.there[s]++;
      else if (this.was[s]) this.lost[s]++;
      this.was[s] = on;
    }
    if (time - this.since > EVERY) {
      if (hosted) toHost({ type: 'vitals', text: this.line(time) });
      this.begin(time);
    }
  }

  private begin(time: number) {
    const { vision } = this.knight;
    this.since = time;
    this.pictures = this.late = this.worst = 0;
    this.frames = vision.frames;
    this.missed = vision.missed;
    for (const s of SIDES) this.there[s] = this.lost[s] = 0;
  }

  line(time: number) {
    const { vision, stage, pace, delay } = this.knight;
    const seconds = (time - this.since) / 1000;
    const { meters, latest } = vision;
    const ms = (m: { quantile(q: number): number }) =>
      `${m.quantile(0.5).toFixed(0)}/${m.quantile(0.95).toFixed(0)}`;
    const hand = (s: 'left' | 'right') =>
      `${s} ${Math.round((100 * this.there[s]) / Math.max(1, this.pictures))} % lost ${this.lost[s]}x`;
    return [
      `${showing()} ${innerWidth}x${innerHeight}@${devicePixelRatio}`,
      `${(this.pictures / seconds).toFixed(1)} fps, ${this.late} late, worst ${this.worst.toFixed(0)} ms, resolution ${stage.quality}, display ${pace.rate.toFixed(0)}`,
      `camera ${get().camera} ${latest ? `${latest.width}x${latest.height}` : ''} ${((vision.frames - this.frames) / seconds).toFixed(1)}/s, ${vision.missed - this.missed} missed, lightened ${(latest?.gain ?? 1).toFixed(2)}`,
      `ms: draw ${ms(meters.render)}, hands ${ms(meters.hands)}, face ${ms(meters.face)}, body ${ms(meters.body)}, delay ${delay.toFixed(0)}`,
      `hands: ${hand('left')}, ${hand('right')}`,
      `${vision.device} ${this.card}`,
    ].join('; ');
  }
}
