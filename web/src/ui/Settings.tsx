import { type ReactNode, useEffect, useId, useState } from 'react';
import { change, set, useKnight } from '../app/store.ts';
import { hosted, toHost } from '../host/bridge.ts';
import { guessFieldOfView, listCameras } from '../vision/camera.ts';
import { Tool, useApp } from './App.tsx';
import { Close } from './icons.tsx';

function Switch({
  name,
  note,
  on,
  onChange,
}: {
  name: string;
  note?: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="row">
      <span id={id}>{name}</span>
      <button
        type="button"
        className="switch"
        role="switch"
        data-air
        aria-checked={on}
        aria-labelledby={id}
        onClick={() => onChange(!on)}
      />
      {note && <small>{note}</small>}
    </div>
  );
}

function Text({
  name,
  note,
  value,
  placeholder,
  onChange,
}: {
  name: string;
  note?: string;
  value: string;
  placeholder: string;
  onChange: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="row">
      <label htmlFor={id}>{name}</label>
      <input
        id={id}
        type="text"
        maxLength={24}
        spellCheck={false}
        placeholder={placeholder}
        defaultValue={value}
        onBlur={(e) => onChange(e.target.value.trim())}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      {note && <small>{note}</small>}
    </div>
  );
}

function Range({
  name,
  note,
  value,
  min,
  max,
  step,
  show,
  onChange,
}: {
  name: string;
  note?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const id = useId();
  return (
    <div className="row">
      <label htmlFor={id}>{name}</label>
      <output>{show(value)}</output>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
      {note && <small>{note}</small>}
    </div>
  );
}

const Group = ({ children }: { children: ReactNode }) => <div className="group">{children}</div>;

export function SettingsPanel() {
  const s = useKnight((k) => k.settings);
  const voice = useKnight((k) => k.voice);
  const suited = useKnight((k) => k.suited);
  const key = useKnight((k) => k.key);
  const app = useApp();
  const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    void listCameras().then(setCameras);
  }, []);
  const automatic = guessFieldOfView(app.vision.feed?.label ?? '');
  return (
    <aside className="panel" aria-label="Settings">
      <header>
        <h2>Settings</h2>
        <Tool label="Close" onClick={() => set({ panel: null })}>
          <Close />
        </Tool>
      </header>
      <div className="scroll">
        <Group>
          <Switch name="Wear the gauntlets" on={s.worn} onChange={(worn) => change({ worn })} />
          <Switch
            name="Wear the whole suit"
            note="Helmet, chest, arms and legs. The same as saying “Suit up”."
            on={suited && s.worn}
            onChange={(on) => (on ? app.suitUp() : set({ suited: false }))}
          />
          <Switch name="Name objects in view" on={s.objects} onChange={(objects) => change({ objects })} />
          <Switch
            name="Hologram follows my head"
            note="Move your head to look around the armour, as if the screen were a window."
            on={s.parallax}
            onChange={(parallax) => change({ parallax })}
          />
        </Group>
        <Group>
          <Range
            name="Pointer reach"
            note="Higher covers the whole screen with a smaller movement of the hand."
            value={s.reach}
            min={1}
            max={5}
            step={0.25}
            show={(v) => `${v.toFixed(2)}×`}
            onChange={(reach) => change({ reach })}
          />
        </Group>
        <Group>
          {voice !== 'absent' && (
            <Switch
              name="Listen for “Knight”"
              note="Speech is understood on this computer. Press Space to skip the name."
              on={s.voice}
              onChange={(on) => change({ voice: on })}
            />
          )}
          {hosted && voice === 'absent' && (
            <div className="row">
              <span>Voice</span>
              <button
                type="button"
                className="button"
                data-air
                onClick={() => toHost({ type: 'window', op: 'setup' })}
              >
                Add
              </button>
              <small>
                Talk to Knight and hear it answer. This closes Knight and opens its setup, which shows what it
                will download.
              </small>
            </div>
          )}
          <Switch name="Sound" on={s.sound} onChange={(sound) => change({ sound })} />
          <Range
            name="Volume"
            value={s.volume}
            min={0}
            max={1}
            step={0.05}
            show={(v) => `${Math.round(v * 100)} %`}
            onChange={(volume) => change({ volume })}
          />
          {hosted && voice !== 'absent' && (
            <Text
              name="Knight calls me"
              placeholder="Nothing"
              value={s.address}
              onChange={(address) => change({ address })}
            />
          )}
          {hosted && voice !== 'absent' && (
            <div className="row">
              <span>OpenAI key</span>
              <button
                type="button"
                className="button"
                data-air
                onClick={() => toHost({ type: 'key', action: key ? 'clear' : 'set' })}
              >
                {key ? 'Remove' : 'Add'}
              </button>
              <small>
                {key
                  ? 'Kept in Windows Credential Manager. What you say goes to OpenAI only while you dictate in Hindi or Gujarati, and when you call Knight and it does not understand.'
                  : 'Optional. Adds Hindi and Gujarati, and requests in your own words. Without it, nothing you say leaves this computer.'}
              </small>
            </div>
          )}
        </Group>
        <Group>
          <div className="row">
            <label htmlFor="camera">Camera</label>
            <select id="camera" value={s.camera} onChange={(e) => change({ camera: e.target.value })}>
              <option value="">Automatic</option>
              {cameras.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <Range
            name="Lens angle of the camera"
            note="Change this only if distances look wrong or the armour is too large or too small."
            value={s.view || automatic}
            min={50}
            max={100}
            step={1}
            show={(v) => (s.view ? `${v}°` : `${v}°, automatic`)}
            onChange={(view) => change({ view: view === automatic ? 0 : view })}
          />
        </Group>
      </div>
    </aside>
  );
}
