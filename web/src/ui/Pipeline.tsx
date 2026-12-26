import { useEffect, useRef, useState } from 'react';
import type { Knight } from '../app/knight.ts';
import { type StageId, set, useKnight } from '../app/store.ts';
import { now } from '../core/time.ts';
import type { Meter } from '../vision/meter.ts';
import { useApp } from './App.tsx';

interface Row {
  id: StageId;
  name: string;
  short: string;
  about: string;
  meter: (k: Knight) => Meter | number[];
  value: (k: Knight) => string;
  facts: (k: Knight) => [string, string][];
}

const ms = (v: number) => `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`;
const hz = (v: number) => (v ? `${v < 10 ? v.toFixed(1) : Math.round(v)} per second` : 'paused');
const first = (k: Knight) => k.views.right.live ?? k.views.left.live;

const ROWS: Row[] = [
  {
    id: 'capture',
    name: 'Capture',
    short: 'Frames from the webcam',
    about:
      'Frames go from the camera driver straight to the vision thread, never through a video player, which would add a delay. The camera’s own clock tells when each one was taken, so motion can be measured correctly even when frames arrive unevenly.',
    meter: (k) => k.vision.meters.capture,
    value: (k) => `${Math.round(k.vision.meters.capture.rate(now()))} fps`,
    facts: (k) => [
      ['Camera', k.vision.feed?.label.replace(/\s*\(.*\)$/, '') ?? 'none'],
      ['Picture', k.vision.latest ? `${k.vision.latest.width} × ${k.vision.latest.height}` : 'none'],
      ['Frames lost', `${k.vision.missed} of ${k.vision.frames + k.vision.missed}`],
      [
        'Light',
        k.vision.light
          ? k.vision.light.brightness < 0.16
            ? 'too dark'
            : k.vision.light.brightness > 0.8
              ? 'too bright'
              : 'good'
          : 'unknown',
      ],
    ],
  },
  {
    id: 'detect',
    name: 'Detect',
    short: 'Finds hands and 21 points on each',
    about:
      'A neural network finds palms, a second one places 21 points on every hand, and a third names the gesture. They run on your graphics card, in a thread of their own. The crosses show the points exactly as the network returned them.',
    meter: (k) => k.vision.meters.hands,
    value: (k) => ms(k.vision.meters.hands.quantile(0.5)),
    facts: (k) => [
      ['Runs on', k.vision.device === 'GPU' ? 'graphics card' : 'processor'],
      ['Hands', String(k.vision.hands.size)],
      ['Slowest of 20', ms(k.vision.meters.hands.quantile(0.95))],
    ],
  },
  {
    id: 'track',
    name: 'Track',
    short: 'Knows which hand is which',
    about:
      'The network forgets everything between frames. This step remembers: it matches hands by how they were moving, so left and right never swap when they cross, and it ignores a second hand until it was there for three frames.',
    meter: (k) => k.vision.meters.solver,
    value: () => '',
    facts: (k) => {
      const all = [...k.vision.hands.values()];
      return all.length
        ? all.map((h): [string, string] => [
            `${h.side === 'left' ? 'Left' : 'Right'}, no. ${h.id}`,
            `${((now() - h.since) / 1000).toFixed(0)} s in view`,
          ])
        : [['Hands', 'none in view']];
    },
  },
  {
    id: 'rebuild',
    name: 'Reconstruct',
    short: 'Fits a real hand to the points',
    about:
      'Loose points stretch and jitter. This step solves for a hand that could exist: fixed bone lengths, joints that bend only as far as yours do, 27 unknowns in all. It also learns your proportions while you move, so there is nothing to calibrate.',
    meter: (k) => k.vision.meters.solver,
    value: (k) => ms(k.vision.meters.solver.quantile(0.5)),
    facts: (k) => {
      const h = first(k);
      if (!h) return [['Hands', 'none in view']];
      const s = h.seen.shape;
      return [
        ['Fits the points to', `${h.seen.pose.error.toFixed(1)} mm`],
        ['Your middle finger', `${((s.bones[6]! + s.bones[7]! + s.bones[8]!) * 1000).toFixed(0)} mm`],
        ['Your palm', `${(s.base[7]! * 1000).toFixed(0)} mm`],
      ];
    },
  },
  {
    id: 'predict',
    name: 'Predict',
    short: 'Closes the gap to the present',
    about:
      'What a camera shows is already in the past. A motion filter follows position, speed and acceleration of every joint and draws the hand where it is now. It is calm when you hold still and quick when you move.',
    meter: (k) => k.vision.meters.capture,
    value: (k) => `+${Math.round(k.ahead)} ms`,
    facts: (k) => {
      const h = first(k);
      return [
        ['Age of the camera picture', ms(k.delay)],
        ['Predicted ahead', ms(k.ahead)],
        ['Hand speed', h ? `${(h.estimate.speed * k.views[h.side].distance).toFixed(2)} m/s` : 'no hand'],
      ];
    },
  },
  {
    id: 'context',
    name: 'Understand',
    short: 'Face, arms, objects and light',
    about:
      'Three more networks look around the hands. Your face keeps the lens on your eye and gives the hologram its depth, your elbows place the forearms, and objects get a name. They run on the processor and rest in between, so the hands always come first.',
    meter: (k) => k.vision.meters.face,
    value: (k) => ms(k.vision.meters.face.quantile(0.5)),
    facts: (k) => {
      const m = k.vision.meters;
      const t = now();
      const items = k.vision.objects?.items ?? [];
      return [
        ['Face', `${ms(m.face.quantile(0.5))}, ${hz(m.face.rate(t))}`],
        ['Arms', `${ms(m.body.quantile(0.5))}, ${hz(m.body.rate(t))}`],
        ['Objects', `${ms(m.objects.quantile(0.5))}, ${hz(m.objects.rate(t))}`],
        ['In view', items.length ? [...new Set(items.map((i) => i.name))].join(', ') : 'nothing it knows'],
      ];
    },
  },
  {
    id: 'render',
    name: 'Draw',
    short: 'Puts the armour in the picture',
    about:
      'Every plate moves on the graphics card, lit by the colours of your room. Between two camera frames the picture of your hand is moved along with the armour, so both run at the full rate of your display.',
    meter: (k) => k.pace.history as number[],
    value: (k) => `${Math.round(k.pace.rate)} fps`,
    facts: (k) => [
      ['Work per picture', ms(k.vision.meters.render.quantile(0.5))],
      ['Late pictures', `${k.pace.late} of ${k.pace.frames}`],
      ['3D resolution', `${Math.round(k.stage.quality * 100)} %`],
      ['Triangles', `${Math.round(k.stage.renderer.info.render.triangles / 1000)} thousand`],
    ],
  },
];

export function Pipeline() {
  const app = useApp();
  const chosen = useKnight((s) => s.stage);
  const [, beat] = useState(0);
  useEffect(() => {
    const id = setInterval(() => beat((n) => n + 1), 250);
    return () => {
      clearInterval(id);
      set({ stage: null });
    };
  }, []);
  return (
    <aside className="panel" aria-label="How Knight sees">
      <header>
        <h2>How Knight sees</h2>
        <output>{ms(app.delay)} behind you</output>
      </header>
      <div className="scroll">
        <ol className="stages">
          {ROWS.map((row) => {
            const open = chosen === row.id;
            const m = row.meter(app);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  className="stage"
                  data-air
                  aria-expanded={open}
                  onClick={() => set({ stage: open ? null : row.id })}
                >
                  <span>
                    <strong>{row.name}</strong>
                    <small>{row.short}</small>
                  </span>
                  <Spark
                    values={Array.isArray(m) ? m.slice(-80) : m.history()}
                    hidden={row.id === 'track' || row.id === 'predict'}
                  />
                  <output>{row.value(app)}</output>
                </button>
                {open && (
                  <div className="about">
                    <p>{row.about}</p>
                    <dl>
                      {row.facts(app).map(([k, v]) => (
                        <div key={k} style={{ display: 'contents' }}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </aside>
  );
}

/** The last few seconds of a duration in milliseconds. Hover to read a value. */
function Spark({ values, hidden }: { values: number[]; hidden: boolean }) {
  const box = useRef<HTMLSpanElement>(null);
  const [at, setAt] = useState<number | null>(null);
  if (hidden || values.length < 3) return <span />;
  const sorted = [...values].sort((a, b) => a - b);
  const top = Math.max(sorted[Math.floor(sorted.length * 0.97)]! * 1.25, 0.5);
  const x = (i: number) => (i / (values.length - 1)) * 100;
  const y = (v: number) => 25 - Math.min(1, v / top) * 24;
  const i = at === null ? null : Math.round(at * (values.length - 1));
  return (
    <span
      className="spark"
      ref={box}
      role="img"
      aria-label={`Recent durations, typically ${ms(sorted[sorted.length >> 1]!)}`}
      onPointerMove={(e) => {
        const r = box.current!.getBoundingClientRect();
        setAt(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
      }}
      onPointerLeave={() => setAt(null)}
    >
      <svg viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true">
        <path d={values.map((v, n) => `${n ? 'L' : 'M'}${x(n).toFixed(1)} ${y(v).toFixed(1)}`).join('')} />
      </svg>
      {i !== null && (
        <>
          <i style={{ left: `${x(i)}%` }} />
          <b style={{ left: `${x(i)}%` }}>{ms(values[i]!)}</b>
        </>
      )}
    </span>
  );
}
