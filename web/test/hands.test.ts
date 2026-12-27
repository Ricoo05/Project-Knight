import { describe, expect, it } from 'vitest';
import { AirCursor } from '../src/core/air-cursor.ts';
import { type ControlHand, type DesktopAction, DesktopControl } from '../src/core/desktop.ts';
import { features, type HandFeatures, nameSign, touching } from '../src/core/gestures.ts';
import { HandTracker, type Side } from '../src/core/tracker.ts';
import photos from './landmarks.json' with { type: 'json' };
import { detect, POSES } from './synthetic.ts';

const ASPECT = 16 / 9;

describe('gesture features', () => {
  const read = (pose: keyof typeof POSES, side: Side = 'right') => {
    const d = detect(side, POSES[pose], 0.1, -0.1);
    return features(d.world, d.image, ASPECT);
  };
  it.each(['left', 'right'] as const)('recognises every pose of the %s hand', (side) => {
    expect(read('open', side).open).toBe(true);
    expect(read('point', side).point).toBe(true);
    expect(read('v', side).v).toBe(true);
    expect(read('three', side).three).toBe(true);
    expect(read('fist', side).fist).toBe(true);
  });

  it.each(['left', 'right'] as const)(
    'never takes a fist for a pinch, or a pinch for a fist (%s)',
    (side) => {
      const pinch = read('pinch', side);
      expect(touching(pinch)).toBe(true);
      expect(pinch.tucked).toBe(false);
      expect(nameSign(pinch, 'None', 0)).toBe('Pinch');
      expect(read('fist', side).tucked).toBe(true);
    },
  );

  it.each([
    ['fist', 'Fist', true],
    ['thumb_up', 'Thumb up', true],
    ['victory', 'V sign', false],
    ['pointing_up', 'Point', false],
  ] as const)('names the photograph of a %s', (name, sign, tucked) => {
    const { world, image, aspect, gesture, gscore } = photos[name];
    const f = features(world.flat(), Float32Array.from(image.flat()), aspect);
    expect(nameSign(f, gesture, gscore)).toBe(sign);
    expect(f.tucked).toBe(tucked);
  });
});

describe('hand identity', () => {
  const FRAME = 33;
  const hand = (side: Side, x: number, y = -0.1) => detect(side, POSES.open, x, y);

  /** A tracker that already knows a right hand. */
  const met = () => {
    const t = new HandTracker();
    for (let i = -10; i < 0; i++) t.update([hand('right', 0.3)], i * FRAME, ASPECT);
    return t;
  };

  it('shows a hand only after it proves itself, the first one and the second one', () => {
    const t = new HandTracker();
    const both = [hand('right', 0.3), hand('left', -0.3)];
    expect(t.update([both[0]!], 0, ASPECT)).toHaveLength(0);
    expect(t.update([both[0]!], FRAME, ASPECT)).toHaveLength(0);
    expect(t.update(both, 2 * FRAME, ASPECT)).toHaveLength(1);
    expect(t.update(both, 3 * FRAME, ASPECT)).toHaveLength(1);
    expect(t.update(both, 4 * FRAME, ASPECT)).toHaveLength(2);
  });

  it('knows a hand again that was missing for a moment and moved on', () => {
    const t = met();
    const [before] = t.update([hand('right', 0.3)], 0, ASPECT);
    for (let i = 1; i < 18; i++) expect(t.update([], i * FRAME, ASPECT)).toHaveLength(0);
    const [after] = t.update([hand('right', 0.12)], 18 * FRAME, ASPECT);
    expect(after?.id).toBe(before!.id);
    // After such a gap the old movement counts for nothing.
    expect(after?.fresh).toBe(true);
  });

  it('never shows a phantom that flickers', () => {
    const t = met();
    for (let i = 0; i < 60; i++) {
      const list = [hand('right', 0.3)];
      if (i % 3 !== 2) list.push(hand('left', -0.35));
      expect(t.update(list, i * FRAME, ASPECT)).toHaveLength(1);
    }
  });

  it('merges one hand that is reported twice', () => {
    const t = met();
    const copy = { ...hand('right', 0.302), side: 'left' as const };
    for (let i = 0; i < 20; i++)
      expect(t.update([hand('right', 0.3), copy], i * FRAME, ASPECT)).toHaveLength(1);
  });

  it('keeps left and right through a crossing and a wrong label', () => {
    const t = new HandTracker();
    let ids: Record<string, number> = {};
    for (let i = 0; i <= 60; i++) {
      const s = i / 60;
      const a = hand(i % 9 === 4 ? 'left' : 'right', 0.35 - 0.7 * s, -0.02);
      const b = hand('left', -0.35 + 0.7 * s, -0.24);
      const seen = t.update(i % 2 ? [a, b] : [b, a], i * FRAME, ASPECT);
      if (i === 10) ids = Object.fromEntries(seen.map((h) => [h.side, h.id]));
      if (i > 10) for (const h of seen) expect(h.id).toBe(ids[h.side]);
    }
  });
});

const BASE: HandFeatures = {
  curl: [0, 0, 1, 1, 1],
  extended: [true, false, false, false],
  pinch: 1,
  middlePinch: 1,
  point: true,
  two: false,
  v: false,
  three: false,
  open: false,
  fist: false,
  tucked: false,
  thumb: false,
};
const FIST: HandFeatures = {
  ...BASE,
  curl: [1, 1, 1, 1, 1],
  extended: [false, false, false, false],
  point: false,
  fist: true,
  tucked: true,
  pinch: 0.7,
};
const V: HandFeatures = { ...BASE, extended: [true, true, false, false], point: false, two: true, v: true };
const PINCH: HandFeatures = { ...BASE, pinch: 0.22, point: false, extended: [false, false, false, false] };

/** Plays hand poses into the controller at 30 frames per second and records what it does. */
function player() {
  const log: string[] = [];
  const control = new DesktopControl((a: DesktopAction) =>
    log.push('step' in a ? `${a.type}${a.step}` : a.type === 'arm' ? `arm:${a.on}` : a.type),
  );
  let time = 1000;
  const image = (x: number, y: number) => {
    const p = new Float32Array(63);
    for (const i of [6, 7, 8, 12]) {
      p[i * 3] = x;
      p[i * 3 + 1] = y;
    }
    p[27] = x;
    p[28] = y + 0.2;
    return p;
  };
  const play = (ms: number, f: HandFeatures | null, x = 0.5, y = 0.34, side: Side = 'right') => {
    for (const end = time + ms; time < end; time += 33) {
      const hands: ControlHand[] = f ? [{ side, features: f, image: image(x, y) }] : [];
      control.update(hands, time, ASPECT);
    }
  };
  const arm = () => {
    play(1700, V);
    play(950, BASE);
    log.length = 0;
  };
  return { control, log, play, arm, now: () => time };
}

describe('desktop control', () => {
  it('needs a V sign held for a second and a half', () => {
    const p = player();
    p.play(1200, V);
    expect(p.log).toEqual([]);
    p.play(500, V);
    expect(p.log).toEqual(['arm:true']);
  });

  it('does nothing before it is armed', () => {
    const p = player();
    p.play(600, BASE);
    p.play(150, PINCH);
    p.play(600, BASE);
    expect(p.log).toEqual([]);
  });

  it('clicks once per pinch, and twice for two', () => {
    const p = player();
    p.arm();
    for (let i = 0; i < 2; i++) {
      p.play(120, PINCH);
      p.play(160, BASE);
    }
    expect(p.log).toEqual(['click', 'click']);
  });

  it('does not click when the hand arrives already pinched', () => {
    const p = player();
    p.arm();
    p.play(400, null);
    p.play(200, PINCH);
    p.play(200, BASE);
    expect(p.log).toEqual([]);
  });

  it('drags while a pinch moves and lets go afterwards', () => {
    const p = player();
    p.arm();
    p.play(450, PINCH, 0.5);
    p.play(200, PINCH, 0.53);
    p.play(200, BASE, 0.53);
    expect(p.log).toEqual(['down', 'up']);
  });

  it('lets go of a drag when the hand disappears', () => {
    const p = player();
    p.arm();
    p.play(450, PINCH, 0.5);
    p.play(200, PINCH, 0.53);
    p.play(300, null);
    expect(p.log).toEqual(['down', 'up']);
  });

  it('stops on a held fist and when the hands are away', () => {
    const p = player();
    p.arm();
    p.play(850, FIST);
    expect(p.log).toEqual(['arm:false']);
    const q = player();
    q.arm();
    q.play(2200, null);
    expect(q.log).toEqual(['arm:false']);
  });

  it('never clicks while the hand closes to a fist', () => {
    const p = player();
    p.arm();
    // On its way in, the index finger brushes the thumb. In the fist they stay together.
    p.play(100, PINCH);
    p.play(850, { ...FIST, pinch: 0.25 });
    expect(p.log).toEqual(['arm:false']);
  });

  it('scrolls with two fingers', () => {
    const p = player();
    p.arm();
    for (let i = 0; i < 6; i++) p.play(70, { ...V, v: false }, 0.5, 0.5 - i * 0.04);
    expect(p.log.length).toBeGreaterThanOrEqual(3);
    expect(new Set(p.log)).toEqual(new Set(['scroll1']));
  });

  it('freezes the pointer while the fingers close', () => {
    const p = player();
    p.arm();
    p.play(400, BASE, 0.5, 0.34);
    const before = p.control.pointer.read(p.now());
    // The fingertip dips towards the thumb on its way to the pinch.
    [0.8, 0.62, 0.48].forEach((pinch, i) => {
      p.play(33, { ...BASE, pinch }, 0.5, 0.345 + i * 0.006);
    });
    p.play(100, PINCH, 0.5, 0.365);
    const after = p.control.pointer.read(p.now());
    expect(Math.abs(after.y - before.y)).toBeLessThan(0.01);
  });
});

describe('using the interface by hand', () => {
  const setup = (dwell = 0) => {
    const cursor = new AirCursor<string>();
    const image = new Float32Array(63);
    for (const i of [6, 7, 8]) {
      image[i * 3] = 0.5;
      image[i * 3 + 1] = 0.34;
    }
    const pressed: string[] = [];
    let time = 0;
    const play = (ms: number, f: HandFeatures) => {
      for (const end = time + ms; time < end; time += 33) {
        const hit = cursor.update(f, image, ASPECT, time, () => ({ target: 'button', dwell }));
        if (hit) pressed.push(hit);
      }
    };
    return { cursor, pressed, play };
  };

  it('presses on release, once', () => {
    const { pressed, play } = setup();
    play(300, BASE);
    play(120, PINCH);
    expect(pressed).toEqual([]);
    play(300, BASE);
    expect(pressed).toEqual(['button']);
  });

  it('chooses by holding still', () => {
    const { pressed, play } = setup(900);
    play(800, BASE);
    expect(pressed).toEqual([]);
    play(300, BASE);
    expect(pressed).toEqual(['button']);
  });

  it('ignores a long squeeze', () => {
    const { pressed, play } = setup();
    play(300, BASE);
    play(2000, PINCH);
    play(100, BASE);
    expect(pressed).toEqual([]);
  });
});
