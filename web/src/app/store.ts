// What the interface shows. Only things that change now and then live here; anything that moves every frame
// is drawn directly by the instrument layer.

import { create } from 'zustand';
import type { Sign } from '../core/gestures.ts';
import { DEFAULT_REACH } from '../core/pointer.ts';
import type { FinishName } from '../render/finishes.ts';
import type { VisionProblem, VisionState } from '../vision/engine.ts';

export type Mode = 'suit' | 'hologram' | 'vision' | 'elements';
export type Panel = 'settings' | 'help' | null;
export type StageId = 'capture' | 'detect' | 'track' | 'rebuild' | 'predict' | 'context' | 'render';
export type Progress = 'waiting' | 'busy' | 'done' | 'failed';

export interface Settings {
  finish: FinishName;
  worn: boolean;
  reach: number;
  voice: boolean;
  sound: boolean;
  volume: number;
  objects: boolean;
  parallax: boolean;
  camera: string;
  /** Horizontal field of view in degrees, 0 for automatic. */
  view: number;
  introduced: boolean;
  /** What Knight calls you, if you told it. */
  address: string;
}

export const DEFAULTS: Settings = {
  finish: 'midnight',
  worn: true,
  reach: DEFAULT_REACH,
  voice: true,
  sound: true,
  volume: 0.7,
  objects: true,
  parallax: true,
  camera: '',
  view: 0,
  introduced: false,
  address: '',
};

export interface Caption {
  id: number;
  who: 'you' | 'knight';
  text: string;
  final: boolean;
}

export type NoteId =
  | 'processor'
  | 'memory'
  | 'clock'
  | 'heading'
  | 'pitch'
  | 'world'
  | 'camera'
  | 'view'
  | 'depth'
  | 'left'
  | 'right'
  | 'voice'
  | 'lens'
  | 'scan';
export type NoteSide = 'above' | 'below' | 'left' | 'right';

export type VoiceState =
  'absent' | 'loading' | 'off' | 'idle' | 'listening' | 'thinking' | 'speaking' | 'dictating';

export interface Interface {
  boot: { vision: Progress; armour: Progress; voice: Progress };
  camera: VisionState;
  problem: VisionProblem | null;
  mode: Mode;
  panel: Panel;
  stage: StageId | null;
  armed: boolean;
  /** The whole suit is on, not only the gauntlets. */
  suited: boolean;
  compact: boolean;
  immersive: boolean;
  hosted: boolean;
  status: string;
  left: Sign | null;
  right: Sign | null;
  voice: VoiceState;
  captions: Caption[];
  notice: string;
  /** What an instrument says about itself, and where it points. */
  note: { id: NoteId; x: number; y: number; side: NoteSide } | null;
  /** An OpenAI key is stored in Windows. */
  key: boolean;
  power: { percent: number; charging: boolean } | null;
  settings: Settings;
}

const STORED = 'knight.settings.3';
const FORMER = 'knight.settings.2';

function load(): Settings {
  try {
    const former = JSON.parse(localStorage.getItem(FORMER) ?? '{}') as Partial<Settings>;
    // Crimson was what everybody started with. The suit comes in midnight blue.
    if (former.finish === 'crimson') delete former.finish;
    const saved = JSON.parse(localStorage.getItem(STORED) ?? 'null') ?? former;
    const known = Object.fromEntries(
      Object.entries(DEFAULTS).map(([k, v]) => {
        const s = saved[k as keyof Settings];
        return [k, typeof s === typeof v ? s : v];
      }),
    );
    return known as unknown as Settings;
  } catch {
    return { ...DEFAULTS };
  }
}

export const useKnight = create<Interface>()(() => ({
  boot: { vision: 'busy', armour: 'busy', voice: 'waiting' },
  camera: 'off',
  problem: null,
  mode: 'suit',
  panel: null,
  stage: null,
  armed: false,
  suited: false,
  compact: false,
  immersive: false,
  hosted: false,
  status: '',
  left: null,
  right: null,
  voice: 'absent',
  captions: [],
  notice: '',
  note: null,
  key: false,
  power: null,
  settings: load(),
}));

export const get = useKnight.getState;
/** What is on the screen. The small window has no room for the lab, so it shows the hands. */
export const showing = (s = get()): Mode => (s.compact && s.mode === 'elements' ? 'suit' : s.mode);
export const set = useKnight.setState;

/** What was chosen before something changed for the moment. */
let chosen: Partial<Settings> = {};

/**
 * Changes settings and remembers them for the next start. Not with `forNow`: an order, which may have been misheard,
 * or a microphone that was missing once, must not decide how Knight starts tomorrow.
 */
export function change(settings: Partial<Settings>, forNow = false) {
  const before = get().settings;
  const names = Object.keys(settings) as (keyof Settings)[];
  if (forNow) chosen = { ...Object.fromEntries(names.map((n) => [n, before[n]])), ...chosen };
  else for (const n of names) delete chosen[n];
  set({ settings: { ...before, ...settings } });
  try {
    localStorage.setItem(STORED, JSON.stringify({ ...get().settings, ...chosen }));
  } catch {
    // Private windows have no storage. The settings then last until the window closes.
  }
}

let captionId = 0;
let captionTimer = 0;
/** Shows what was said. A running transcript replaces itself until it is final. */
export function caption(who: Caption['who'], text: string, final = true) {
  set((s) => {
    const last = s.captions.at(-1);
    if (last && last.who === who && !last.final)
      return { captions: [...s.captions.slice(0, -1), { ...last, text, final }] };
    // A new question replaces the last answer.
    const kept = who === 'you' ? [] : s.captions.filter((c) => c.who === 'you');
    return { captions: [...kept, { id: ++captionId, who, text, final }] };
  });
  clearTimeout(captionTimer);
  captionTimer = window.setTimeout(() => set({ captions: [] }), 5000 + text.length * 55);
}

let noticeTimer = 0;
export function notice(text: string, ms = 4200) {
  set({ notice: text });
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => set({ notice: '' }), ms);
}
