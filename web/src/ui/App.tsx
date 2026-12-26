import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import type { Knight } from '../app/knight.ts';
import { change, get, type Mode, type Progress, set, useKnight } from '../app/store.ts';
import { hosted, toHost } from '../host/bridge.ts';
import { useLab } from '../lab/lab.ts';
import { FINISH_NAMES, FINISHES } from '../render/finishes.ts';
import { Guide } from './Guide.tsx';
import { Book, Camera, CameraOff, Full, Gear, Helm, Keys, Mic, MicOff, Mini, Swap } from './icons.tsx';
import { LabView } from './Lab.tsx';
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
          <Top />
          {live && mode !== 'elements' && mode !== 'vision' && !panel && <Finishes />}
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
      <Boot />
    </Context>
  );
}

const MODES: [Mode, string][] = [
  ['suit', 'Suit'],
  ['hologram', 'Hologram'],
  ['vision', 'Vision'],
  ['elements', 'Elements'],
];

function Top() {
  const mode = useKnight((s) => s.mode);
  const panel = useKnight((s) => s.panel);
  const voice = useKnight((s) => s.voice);
  const speaking = useKnight((s) => s.settings.voice);
  const camera = useKnight((s) => s.camera);
  const app = useApp();
  const bar = useRef<HTMLElement>(null);
  const line = useRef<HTMLElement>(null);
  useEffect(() => {
    const move = () => {
      const on = bar.current?.children[MODES.findIndex(([id]) => id === mode)] as HTMLElement | undefined;
      if (on && line.current)
        line.current.style.transform = `translateX(${on.offsetLeft + 22}px) scaleX(${on.offsetWidth - 44})`;
    };
    move();
    void document.fonts.ready.then(move);
  }, [mode]);
  return (
    <header className="top">
      <div className="name">
        <Helm />
        Knight
        <Rates />
      </div>
      <nav className="modes" ref={bar} aria-label="View">
        {MODES.map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-air
            aria-pressed={mode === id}
            onClick={() => set({ mode: id, panel: null })}
          >
            {label}
          </button>
        ))}
        <i ref={line} />
      </nav>
      <div className="tools">
        {voice !== 'absent' && (
          <Tool
            label={speaking ? 'Stop listening' : 'Listen to me'}
            pressed={speaking}
            onClick={() => change({ voice: !speaking })}
          >
            {speaking ? <Mic /> : <MicOff />}
          </Tool>
        )}
        {(camera === 'live' || camera === 'off') && (
          <Tool
            label={camera === 'live' ? 'Turn the camera off' : 'Turn the camera on'}
            pressed={camera === 'live'}
            onClick={() => void app.look(camera !== 'live')}
          >
            {camera === 'live' ? <Camera /> : <CameraOff />}
          </Tool>
        )}
        <Tool
          label="Gestures and commands"
          open={panel === 'help'}
          onClick={() => set({ panel: panel === 'help' ? null : 'help' })}
        >
          <Book />
        </Tool>
        <Tool
          label="Settings"
          open={panel === 'settings'}
          onClick={() => set({ panel: panel === 'settings' ? null : 'settings' })}
        >
          <Gear />
        </Tool>
        {hosted && (
          <Tool label="Shrink to a small window" onClick={() => toHost({ type: 'window', op: 'mini' })}>
            <Mini />
          </Tool>
        )}
      </div>
    </header>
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

/** Camera and picture rate, measured. */
function Rates() {
  const app = useApp();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const show = () => {
      if (!ref.current) return;
      const camera = app.vision.meters.capture.rate(performance.timeOrigin + performance.now());
      ref.current.textContent =
        get().camera === 'live'
          ? `Picture ${Math.round(app.pace.rate)} fps\nCamera  ${Math.round(camera)} fps`
          : '';
    };
    const id = setInterval(show, 500);
    return () => clearInterval(id);
  }, [app]);
  return <small ref={ref} />;
}

function Finishes() {
  const finish = useKnight((s) => s.settings.finish);
  return (
    <fieldset className="finishes" style={{ border: 0, padding: 0 }} aria-label="Finish of the armour">
      {FINISH_NAMES.map((name) => {
        const f = FINISHES[name];
        return (
          <button
            key={name}
            type="button"
            className="finish"
            data-air
            aria-pressed={finish === name}
            onClick={() => change({ finish: name, worn: true })}
          >
            <span>
              {f.label}
              <small>{f.note}</small>
            </span>
            <i style={{ '--a': f.swatch[0], '--b': f.swatch[1] } as React.CSSProperties} />
          </button>
        );
      })}
    </fieldset>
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
  const [met, setMet] = useState(false);
  useEffect(() => {
    if (seen) setMet(true);
  }, [seen]);
  if (!live || met || panel || mode === 'elements') return null;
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
  const wave = useRef<HTMLCanvasElement>(null);
  const app = useApp();
  useEffect(() => {
    app.wave = wave.current;
    return () => {
      app.wave = null;
    };
  });
  const you = captions.findLast((c) => c.who === 'you');
  const knight = captions.findLast((c) => c.who === 'knight');
  const busy = voice === 'listening' || voice === 'speaking' || voice === 'dictating' || voice === 'thinking';
  return (
    <div className="speech" aria-live="polite">
      {knight && <p key={knight.id}>{knight.text}</p>}
      {you && (
        <p key={you.id} className={`you ${you.final ? '' : 'running'}`}>
          {you.text}
        </p>
      )}
      {busy && <canvas ref={wave} width={440} height={60} />}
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

function Boot() {
  const boot = useKnight((s) => s.boot);
  const camera = useKnight((s) => s.camera);
  const [started, setStarted] = useState(false);
  const done =
    started ||
    (boot.vision === 'done' && boot.armour === 'done' && (camera === 'live' || camera === 'failed'));
  useEffect(() => {
    if (done) setStarted(true);
  }, [done]);
  return (
    <div className={`boot ${done ? 'done' : ''}`} aria-hidden={done}>
      <Helm />
      <ul>
        <li data-state={boot.vision}>
          Vision networks <span>{STEPS[boot.vision]}</span>
        </li>
        <li data-state={boot.armour}>
          Armour <span>{STEPS[boot.armour]}</span>
        </li>
        <li data-state={camera === 'live' ? 'done' : 'busy'}>
          Camera <span>{camera === 'live' ? 'Ready' : 'Starting'}</span>
        </li>
        {boot.voice !== 'waiting' && (
          <li data-state={boot.voice}>
            Voice <span>{STEPS[boot.voice]}</span>
          </li>
        )}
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
