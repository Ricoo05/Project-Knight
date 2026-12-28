import {
  createContext,
  type ReactNode,
  useContext,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { Knight } from '../app/knight.ts';
import { change, get, type Progress, set, useKnight } from '../app/store.ts';
import { hosted, toHost } from '../host/bridge.ts';
import { useLab } from '../lab/lab.ts';
import { FINISHES, type FinishName } from '../render/finishes.ts';
import { bend } from '../visor/bend.ts';
import { arrange, buttons, type ToolName } from '../visor/layout.ts';
import { Explain } from './Explain.tsx';
import { Guide } from './Guide.tsx';
import { Full, Helm, Keys, Swap } from './icons.tsx';
import { Detail, LabView, Table } from './Lab.tsx';
import { Pipeline } from './Pipeline.tsx';
import { SettingsPanel } from './Settings.tsx';

const Context = createContext<Knight | null>(null);
export const useApp = () => useContext(Context)!;

export function App({ knight }: { knight: Knight }) {
  const mode = useKnight((s) => s.mode);
  const panel = useKnight((s) => s.panel);
  const compact = useKnight((s) => s.compact);
  const live = useKnight((s) => s.camera === 'live');
  return (
    <Context value={knight}>
      {compact ? (
        <MiniWindow />
      ) : (
        <>
          <Controls />
          {live && mode === 'vision' && panel !== 'settings' && <Pipeline />}
          {mode === 'elements' && <LabView />}
          <Control />
          <Prompt />
          <Dark />
          <Speech />
          {panel === 'settings' && <SettingsPanel />}
          {panel === 'help' && <Guide />}
          <Notice />
          <Trouble />
        </>
      )}
      <Rehearsal />
      <Boot />
    </Context>
  );
}

/** From pixels of the window to pixels of the page, which are larger in a large window. */
export const shrink = <T extends Record<string, number>>(box: T, z: number) =>
  Object.fromEntries(Object.entries(box).map(([k, v]) => [k, v / z])) as T;

/** A click on the finish that is already on puts the armour on again, for the show. */
function wear(app: Knight, finish: FinishName) {
  const { settings } = get();
  if (settings.worn && settings.finish === finish) app.suitUp();
  else change({ finish, worn: true });
}

/**
 * The controls of the visor. The graphics card draws them, these are the parts that can be clicked, pointed at with
 * a hand, reached with the keyboard and read out.
 */
function Controls() {
  const app = useApp();
  const mode = useKnight((s) => s.mode);
  const panel = useKnight((s) => s.panel);
  const finish = useKnight((s) => s.settings.finish);
  const listening = useKnight((s) => s.settings.voice);
  const voice = useKnight((s) => s.voice);
  const camera = useKnight((s) => s.camera);
  const [size, setSize] = useState([innerWidth, innerHeight] as const);
  useEffect(() => {
    const measure = () => setSize([innerWidth, innerHeight]);
    addEventListener('resize', measure);
    return () => removeEventListener('resize', measure);
  }, []);
  const layout = useMemo(() => arrange(size[0], size[1], mode, panel), [size, mode, panel]);
  const z = Math.max(1, layout.k);
  useEffect(() => {
    // Panels sit in the opening of the visor, wherever the bent glass leaves it.
    const { style } = document.documentElement;
    const { open, k, w, h } = layout;
    const at = { x: 0, y: 0 };
    const put = (name: string, px: number) => style.setProperty(name, `${Math.ceil(px / z)}px`);
    style.setProperty('--z', z.toFixed(3));
    style.setProperty('--k', (k / z).toFixed(3));
    put('--open-top', bend(open.x0 + 60 * k, open.y0, w, h, at).y);
    put('--open-bottom', h - bend(open.x0 + 60 * k, open.y1, w, h, at).y);
    put('--open-left', bend(open.x0, h / 2, w, h, at).x);
    put('--open-right', w - bend(open.x1, h / 2, w, h, at).x);
    // The small window has its own size.
    return () => style.setProperty('--z', '1');
  }, [layout, z]);

  const { views, tools, finishes } = buttons(layout);
  const spot = (id: string, label: string, box: Record<string, number>, on: () => void, state: object) => (
    <button
      key={id}
      type="button"
      className="spot"
      data-air
      data-hot={id}
      aria-label={label}
      style={shrink(box, z)}
      onClick={on}
      onPointerEnter={() => {
        app.visor.hot = id;
      }}
      onPointerLeave={() => {
        app.visor.hot = '';
      }}
      onFocus={(e) => {
        if (e.currentTarget.matches(':focus-visible')) app.visor.hot = id;
      }}
      onBlur={() => {
        app.visor.hot = '';
      }}
      {...state}
    />
  );
  const tool: Record<ToolName, [label: string, act: () => void, state: object] | null> = {
    voice:
      voice === 'absent'
        ? null
        : [
            listening ? 'Stop listening' : 'Listen to me',
            () => change({ voice: !listening }),
            { 'aria-pressed': listening },
          ],
    camera: [
      camera === 'live' ? 'Turn the camera off' : 'Turn the camera on',
      () => void app.look(camera !== 'live'),
      { 'aria-pressed': camera === 'live' },
    ],
    help: [
      'Gestures and commands',
      () => set({ panel: panel === 'help' ? null : 'help' }),
      { 'aria-expanded': panel === 'help' },
    ],
    settings: [
      'Settings',
      () => set({ panel: panel === 'settings' ? null : 'settings' }),
      { 'aria-expanded': panel === 'settings' },
    ],
    mini: hosted ? ['Shrink to a small window', () => toHost({ type: 'window', op: 'mini' }), {}] : null,
  };
  return (
    <div className="controls">
      <h1>Knight</h1>
      <nav aria-label="View">
        {views.map((v) =>
          spot(v.id, v.label, v.box, () => set({ mode: v.id, panel: null }), {
            'aria-pressed': mode === v.id,
          }),
        )}
      </nav>
      <fieldset aria-label="Finish of the armour">
        {finishes.map((f) =>
          spot(`finish ${f.id}`, FINISHES[f.id].label, f.box, () => wear(app, f.id), {
            'aria-pressed': finish === f.id,
          }),
        )}
      </fieldset>
      {tools.map((t) => {
        const it = tool[t.id];
        return it && spot(t.id, it[0], t.box, it[1], it[2]);
      })}
      <Explain layout={layout} z={z} />
    </div>
  );
}

export function Tool({
  label,
  children,
  onClick,
  open,
  pressed,
}: {
  label: string;
  children: ReactNode;
  onClick: () => void;
  open?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      className="tool"
      data-air
      aria-label={label}
      aria-expanded={open}
      aria-pressed={pressed}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Control() {
  const armed = useKnight((s) => s.armed);
  if (!armed) return null;
  return (
    <div className="control" role="status">
      Your hand moves the mouse <small>Make a fist or press Esc to stop</small>
    </div>
  );
}

function Prompt() {
  const live = useKnight((s) => s.camera === 'live');
  const seen = useKnight((s) => !!(s.left || s.right));
  const mode = useKnight((s) => s.mode);
  const panel = useKnight((s) => s.panel);
  const suited = useKnight((s) => s.suited);
  const [met, setMet] = useState(false);
  useEffect(() => {
    if (seen) setMet(true);
  }, [seen]);
  if (!live || met || suited || panel || mode === 'elements') return null;
  return (
    <div className="prompt">
      <h1>Raise a hand</h1>
      <p>Half a metre from the camera, palm or back, whichever you like.</p>
    </div>
  );
}

/** The camera was switched off on purpose. */
function Dark() {
  const camera = useKnight((s) => s.camera);
  const ready = useKnight((s) => s.boot.vision === 'done');
  const mode = useKnight((s) => s.mode);
  const panel = useKnight((s) => s.panel);
  const app = useApp();
  if (camera !== 'off' || !ready || panel || mode === 'elements') return null;
  return (
    <div className="prompt dark">
      <h1>The camera is off</h1>
      <p>Knight sees nothing until you turn it on.</p>
      <button type="button" className="button main" onClick={() => void app.look(true)}>
        Turn it on
      </button>
    </div>
  );
}

function Speech() {
  const captions = useKnight((s) => s.captions);
  const voice = useKnight((s) => s.voice);
  const on = useKnight((s) => s.settings.voice);
  const mode = useKnight((s) => s.mode);
  const open = useLab((s) => !!s.place);
  const you = captions.findLast((c) => c.who === 'you');
  const knight = captions.findLast((c) => c.who === 'knight');
  return (
    <div className="speech" aria-live="polite">
      {knight && <p key={knight.id}>{knight.text}</p>}
      {you && (
        <p key={you.id} className={`you ${you.final ? '' : 'running'}`}>
          {you.text}
        </p>
      )}
      {!knight && !you && mode === 'elements' && open && (
        <span className="hint">
          Pinch and move to turn it. Pinch with both hands and pull to stretch it. A fist goes back.
        </span>
      )}
      {!knight && !you && on && voice === 'idle' && mode !== 'elements' && (
        <span className="hint">Say “Knight, what can you do?”</span>
      )}
    </div>
  );
}

function Notice() {
  const text = useKnight((s) => s.notice);
  return text ? (
    <div className="notice" role="status">
      {text}
    </div>
  ) : null;
}

const STEPS: Record<Progress, string> = {
  waiting: 'Waiting',
  busy: 'Loading',
  done: 'Ready',
  failed: 'Failed',
};

/**
 * The large parts of the interface, drawn once behind the loading screen. The browser has then seen their letters,
 * pictures and code, and opening them later costs no picture.
 */
function Rehearsal() {
  const loading = useKnight((s) => s.boot.vision !== 'done' || s.boot.armour !== 'done');
  // The loading screen itself comes first.
  const second = useDeferredValue(true, false);
  if (!loading || !second) return null;
  return (
    <div aria-hidden="true">
      <Table />
      <Detail place={{ z: 26, kind: 'atom', index: 0 }} />
      <Pipeline />
      <Guide />
    </div>
  );
}

function Boot() {
  const app = useApp();
  const boot = useKnight((s) => s.boot);
  const camera = useKnight((s) => s.camera);
  const [started, setStarted] = useState(false);
  const done =
    started ||
    (boot.vision === 'done' && boot.armour === 'done' && (camera === 'live' || camera === 'failed'));
  useEffect(() => {
    if (!done) return;
    setStarted(true);
    app.visor.open();
  }, [done, app]);
  const parts: [string, Progress][] = [
    ['Vision', boot.vision],
    ['Armour', boot.armour],
    ['Camera', camera === 'live' ? 'done' : camera === 'failed' ? 'failed' : 'busy'],
  ];
  if (boot.voice !== 'waiting') parts.push(['Voice', boot.voice]);
  const share = 360 / parts.length;
  return (
    <div className={`boot ${done ? 'done' : ''}`} aria-hidden={done}>
      <div className="lens">
        <svg viewBox="-110 -110 220 220" aria-hidden="true">
          <circle className="thin" r="106" />
          <circle className="ticks" r="99" pathLength="360" />
          {parts.map(([name, state], i) => (
            <g key={name} transform={`rotate(${i * share - 90 + 4})`}>
              <circle className="track" r="84" pathLength="360" strokeDasharray={`${share - 8} 360`} />
              <circle
                className="fill"
                data-state={state}
                r="84"
                pathLength="360"
                strokeDasharray={`${state === 'done' ? share - 8 : state === 'busy' ? (share - 8) * 0.34 : 0} 360`}
              />
            </g>
          ))}
          <circle className="dashes" r="66" pathLength="100" />
          <circle className="thin" r="58" />
        </svg>
        <Helm />
      </div>
      <ul>
        {parts.map(([name, state]) => (
          <li key={name} data-state={state}>
            {name} <span>{STEPS[state]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const TROUBLE = {
  denied: [
    'Knight cannot use the camera',
    'Windows or the browser refused access. Allow the camera for this app in Windows under Settings, Privacy & security, Camera. The picture is only processed on this computer.',
  ],
  missing: [
    'No camera found',
    'Connect a webcam, then try again. If one is built in, a key or a slider on the laptop may have switched it off.',
  ],
  busy: [
    'Another program is using the camera',
    'Close the video call or camera app that has it open, then try again.',
  ],
  lost: ['The camera stopped', 'It was unplugged, or another program took it. Reconnect it, then try again.'],
  engine: [
    'The vision networks did not start',
    'A file may be missing, or the graphics driver refused. Try again. If it keeps happening, the line below says what went wrong.',
  ],
} as const;

function Trouble() {
  const problem = useKnight((s) => s.problem);
  const app = useApp();
  if (!problem) return null;
  const [title, text] = TROUBLE[problem.kind];
  return (
    <div className="trouble" role="alertdialog" aria-label={title}>
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
        <button type="button" className="button main" onClick={() => void app.start()}>
          Try again
        </button>
        <code>{problem.detail}</code>
      </div>
    </div>
  );
}

/** What remains on screen while the hand controls Windows. */
function MiniWindow() {
  const armed = useKnight((s) => s.armed);
  const status = useKnight((s) => s.status);
  const camera = useKnight((s) => s.camera);
  const app = useApp();
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    app.bar = bar.current;
    return () => {
      app.bar = null;
    };
  }, [app]);
  return (
    <div className="mini">
      <header>
        {armed ? <span className="live">In control</span> : <span />}
        <span style={{ display: 'flex' }}>
          <Tool label="Keyboard" onClick={() => toHost({ type: 'keyboard' })}>
            <Keys />
          </Tool>
          <Tool label="Other side" onClick={() => toHost({ type: 'window', op: 'side' })}>
            <Swap />
          </Tool>
          <Tool label="Full window" onClick={() => toHost({ type: 'window', op: 'studio' })}>
            <Full />
          </Tool>
        </span>
      </header>
      <span />
      <footer>
        <strong>{camera === 'live' ? status || 'Tracking' : 'Camera off'}</strong>
        <small>{armed ? 'Fist or Esc to stop' : 'Hold a V sign to take control'}</small>
        <i ref={bar} />
      </footer>
    </div>
  );
}
