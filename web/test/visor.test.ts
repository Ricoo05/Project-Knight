import { describe, expect, it } from 'vitest';
import type { Mode } from '../src/app/store.ts';
import { BEND, bend } from '../src/visor/bend.ts';
import { areas, arrange, buttons, instruments } from '../src/visor/layout.ts';
import { border, height, sunAt } from '../src/visor/sky.ts';

const at = { x: 0, y: 0 };
const SIZES = [
  [1536, 786],
  [1536, 864],
  [1920, 1080],
  [2560, 1440],
  [1100, 700],
  [3440, 1440],
] as const;
const MODES: Mode[] = ['suit', 'hologram', 'vision', 'elements'];

describe('the bent glass', () => {
  it('leaves the middle where it is and is the same on both sides', () => {
    bend(768, 393, 1536, 786, at);
    expect(at.x).toBeCloseTo(768);
    expect(at.y).toBeCloseTo(393);
    const left = { ...bend(100, 60, 1536, 786, at) };
    const right = { ...bend(1436, 60, 1536, 786, at) };
    expect(left.x + right.x).toBeCloseTo(1536);
    expect(left.y).toBeCloseTo(right.y);
  });

  it('pulls the corners in and never folds', () => {
    bend(0, 0, 1000, 500, at);
    expect(at.y).toBeCloseTo((BEND[0] * 500) / 2);
    expect(at.x).toBeGreaterThan(0);
    let last = Number.NEGATIVE_INFINITY;
    for (let x = 0; x <= 1000; x += 10) {
      bend(x, 20, 1000, 500, at);
      expect(at.x).toBeGreaterThan(last);
      last = at.x;
    }
  });
});

describe('the layout', () => {
  it('keeps every control and instrument inside the window at any size', () => {
    for (const [w, h] of SIZES)
      for (const mode of MODES) {
        const l = arrange(w, h, mode);
        const { views, tools, finishes } = buttons(l);
        const all = [...views, ...tools, ...finishes, ...instruments(l, mode, null, true)];
        for (const { id, box } of all) {
          const where = `${id} in ${mode} at ${w} x ${h}`;
          expect(box.left, where).toBeGreaterThanOrEqual(-6);
          expect(box.top, where).toBeGreaterThanOrEqual(-6);
          expect(box.left + box.width, where).toBeLessThanOrEqual(w + 6);
          expect(box.top + box.height, where).toBeLessThanOrEqual(h + 6);
          expect(box.width, where).toBeGreaterThan(20);
          expect(box.height, where).toBeGreaterThan(20);
        }
      }
  });

  it('never puts two controls on top of each other', () => {
    for (const [w, h] of SIZES)
      for (const mode of MODES) {
        const l = arrange(w, h, mode);
        const { views, tools, finishes } = buttons(l);
        const all = [...views, ...tools, ...finishes];
        for (let i = 0; i < all.length; i++)
          for (let j = i + 1; j < all.length; j++) {
            const a = all[i]!.box;
            const b = all[j]!.box;
            const wide = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
            const high = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
            // A little shared border is fine, the middle of a button is not.
            expect(
              Math.min(wide, high),
              `${all[i]!.id} and ${all[j]!.id} in ${mode} at ${w} x ${h}`,
            ).toBeLessThan(9);
          }
      }
  });

  it('hides instruments that a panel covers', () => {
    const l = arrange(1536, 786, 'suit', 'settings');
    const ids = areas(l, 'suit', 'settings', true).map((a) => a[0]);
    expect(ids).not.toContain('world');
    expect(areas(l, 'suit', null, true).map((a) => a[0])).toContain('world');
  });
});

describe('the sun', () => {
  it('stands over the tropics at the solstices and over the equator in March', () => {
    expect(sunAt(new Date('2026-06-21T12:00:00Z')).lat).toBeCloseTo(23.43, 0);
    expect(sunAt(new Date('2026-12-21T12:00:00Z')).lat).toBeCloseTo(-23.43, 0);
    expect(Math.abs(sunAt(new Date('2026-03-20T14:46:00Z')).lat)).toBeLessThan(0.3);
  });

  it('is over Greenwich around noon and moves west', () => {
    const noon = sunAt(new Date('2026-04-15T12:00:00Z'));
    expect(Math.abs(noon.lon)).toBeLessThan(1);
    const later = sunAt(new Date('2026-04-15T15:00:00Z'));
    expect(later.lon).toBeCloseTo(noon.lon - 45, 0);
  });

  it('rises and sets on the line between day and night', () => {
    const sun = sunAt(new Date('2026-12-27T06:30:00Z'));
    for (let lon = -180; lon < 180; lon += 30) expect(height(lon, border(lon, sun), sun)).toBeCloseTo(0, 5);
    // Half past six in the morning UTC is noon in India: day there, night in California.
    expect(height(73, 21, sun)).toBeGreaterThan(0.5);
    expect(height(-120, 37, sun)).toBeLessThan(0);
  });
});
