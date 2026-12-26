// Compares pointer smoothing on identical synthetic hand movement with a known answer.
// Run: npm run bench. The first version's pointer code is read from Git history when it is available.
import { execFileSync } from 'node:child_process';
import { FrameClock } from '../src/core/clock.ts';
import { Smoothed, type Tuning } from '../src/core/filter.ts';

/** Deterministic noise. */
function random(seed: number) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, gauss: () => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next()) };
}

type Path = (t: number) => [number, number];
const ease = (s: number) => s ** 3 * (10 - 15 * s + 6 * s * s);

/** Human reaching: minimum-jerk moves between random targets with short stops. Units: screen widths. */
function reaching(seed: number, quick: number, slow: number, rest: number): Path {
  const r = random(seed);
  const legs: { t: number; d: number; a: [number, number]; b: [number, number] }[] = [];
  let t = 0.6;
  let at: [number, number] = [0.5, 0.5];
  while (t < 40) {
    const to: [number, number] = [0.1 + 0.8 * r.next(), 0.1 + 0.8 * r.next()];
    const d = quick + (slow - quick) * r.next();
    legs.push({ t, d, a: at, b: to });
    t += d + rest * (0.4 + r.next());
    at = to;
  }
  return (time) => {
    const leg = legs.findLast((l) => l.t <= time);
    if (!leg) return [0.5, 0.5];
    const s = ease(Math.min(1, (time - leg.t) / leg.d));
    return [leg.a[0] + (leg.b[0] - leg.a[0]) * s, leg.a[1] + (leg.b[1] - leg.a[1]) * s];
  };
}

export const PATHS: Record<string, Path> = {
  still: () => [0.5, 0.5],
  'slow aim': (t) => [0.3 + 0.012 * t, 0.5 + 0.02 * Math.sin(t * 0.9)],
  reach: reaching(3, 0.35, 0.8, 0.5),
  'quick reach': reaching(8, 0.18, 0.3, 0.35),
  wave: (t) => [0.5 + 0.3 * Math.sin(2 * Math.PI * 1.1 * t), 0.5 + 0.1 * Math.sin(2 * Math.PI * 2.2 * t)],
};

interface Method {
  push(x: number, y: number, captured: number, arrived: number): void;
  read(now: number): [number, number];
}

// The camera as measured on the target laptop: 30 fps nominal, uneven arrival (95th percentile near 47 ms),
// 9 to 17 ms of inference. NOISE is landmark jitter after the 3.5x reach of the pointer, in screen widths.
const NOISE = 0.0021;
const SCREEN = 1920;

export function run(path: Path, make: () => Method, seed = 1) {
  const r = random(seed);
  const method = make();
  const events: { at: number; x: number; y: number; captured: number }[] = [];
  for (let k = 0; k < 1150; k++) {
    const exposed = k * 33.367;
    const captured = exposed + (r.next() < 0.12 ? 11 * r.next() + 4 : 3.2 * r.next());
    const [x, y] = path(exposed / 1000);
    events.push({
      at: captured + 9 + 8 * r.next(),
      captured,
      x: x + NOISE * r.gauss(),
      y: y + NOISE * 1.78 * r.gauss(),
    });
  }
  let i = 0;
  let error = 0;
  let shake = 0;
  let worst = 0;
  let n = 0;
  let last: [number, number] | undefined;
  let lastStep = [0, 0];
  for (let now = 0; now < 38000; now += 1000 / 60) {
    while (i < events.length && events[i]!.at <= now) {
      const e = events[i++]!;
      method.push(e.x, e.y, e.captured, e.at);
    }
    const p = method.read(now);
    if (now < 1500) {
      last = p;
      continue;
    }
    const [tx, ty] = path(now / 1000);
    const [px, py] = path(now / 1000 - 1 / 60);
    const e = Math.hypot(p[0] - tx, (p[1] - ty) * 0.5625) * SCREEN;
    const step = [
      (p[0] - last![0]) * SCREEN - (tx - px) * SCREEN,
      (p[1] - last![1] - (ty - py)) * SCREEN * 0.5625,
    ];
    error += e * e;
    shake += (step[0]! - lastStep[0]!) ** 2 + (step[1]! - lastStep[1]!) ** 2;
    worst = Math.max(worst, e);
    lastStep = step;
    last = p;
    n++;
  }
  return { error: Math.sqrt(error / n), judder: Math.sqrt(shake / n), worst };
}

export const POINTER: Tuning = { noise: [NOISE, NOISE * 1.78], calm: 0.036, agile: 82 };

export function knight(tuning = POINTER, lead = 0): Method {
  const s = new Smoothed(tuning);
  const clock = new FrameClock();
  const out = [0.5, 0.5];
  return {
    push: (x, y, captured) => s.push([x, y], clock.tick(captured).time),
    read: (now) => (s.started ? ([...s.read(now + lead, out)] as [number, number]) : [0.5, 0.5]),
  };
}

function raw(): Method {
  let p: [number, number] = [0.5, 0.5];
  return { push: (x, y) => (p = [x, y]), read: () => p };
}

function oneEuro(minCut = 1.1, beta = 9): Method {
  let f = [0.5, 0.5];
  let v = [0, 0];
  let t = 0;
  const alpha = (cut: number, dt: number) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
  return {
    push(x, y, captured) {
      const dt = Math.max(0.001, (captured - t) / 1000);
      t = captured;
      const raws = [x, y];
      v = v.map((o, i) => o + alpha(1, dt) * ((raws[i]! - f[i]!) / dt - o));
      f = f.map((o, i) => o + alpha(minCut + beta * Math.abs(v[i]!), dt) * (raws[i]! - o));
    },
    read: () => [f[0]!, f[1]!],
  };
}

async function firstVersion(): Promise<(() => Method) | null> {
  try {
    const code = execFileSync('git', ['show', '485c083:site/pointer.js'], { encoding: 'utf8' });
    const { Pointer } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
    return () => {
      let p: [number, number] = [0.5, 0.5];
      const pointer = new Pointer((_: string, at: { x: number; y: number }) => (p = [at.x, at.y]));
      return {
        push: (x, y, _captured, arrived) => pointer.push(x, y, arrived),
        read(now) {
          pointer.tick(now);
          return p;
        },
      };
    };
  } catch {
    return null;
  }
}

if (process.argv[1]?.endsWith('tracking.ts')) {
  const old = await firstVersion();
  const methods: Record<string, () => Method> = {
    raw,
    'one euro': () => oneEuro(),
    ...(old && { 'version 1': old }),
    'version 2': () => knight(),
  };
  console.log(
    'Distance from the true position on a 1920 px screen: rms error / worst error / frame-to-frame judder, px\n',
  );
  console.log(
    ''.padEnd(13) +
      Object.keys(methods)
        .map((m) => m.padStart(22))
        .join(''),
  );
  for (const [name, path] of Object.entries(PATHS)) {
    const cells = Object.values(methods).map((make) => {
      const r = run(path, make);
      return `${r.error.toFixed(1)} / ${r.worst.toFixed(0)} / ${r.judder.toFixed(1)}`.padStart(22);
    });
    console.log(name.padEnd(13) + cells.join(''));
  }
}
