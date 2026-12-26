import { createRoot } from 'react-dom/client';
import { Knight } from './app/knight.ts';
import { Sound } from './app/sound.ts';
import { get, set, useKnight } from './app/store.ts';
import { VoiceLink } from './app/voice.ts';
import { hosted, toHost } from './host/bridge.ts';
import { useLab } from './lab/lab.ts';
import { App } from './ui/App.tsx';
import './ui/style.css';

const knight = new Knight(
  document.querySelector<HTMLCanvasElement>('.world')!,
  document.querySelector<HTMLCanvasElement>('.instruments')!,
);
const sound = new Sound();
new VoiceLink(knight, sound);

const apply = () => {
  const { sound: on, volume } = get().settings;
  sound.enabled = on;
  sound.volume = volume;
};
apply();
useKnight.subscribe((s, old) => {
  if (s.settings.sound !== old.settings.sound || s.settings.volume !== old.settings.volume) apply();
});
// Browsers keep a page silent until it is used. The Knight app allows sound from the start.
const wake = () => void sound.context.resume();
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);

knight.onEvent = (event) => {
  if (event === 'fire') knight.hud.shots++;
  sound.play(event);
};

window.addEventListener('keydown', (e) => {
  if (e.repeat || (e.target as HTMLElement).closest('input, select')) return;
  if (e.key === 'F11') toHost({ type: 'window', op: 'immersive' });
  else if (e.key === 'Escape') {
    if (get().panel) set({ panel: null });
    else if (get().mode === 'elements' && useLab.getState().place) knight.lab.back();
    else if (get().immersive) toHost({ type: 'window', op: 'immersive' });
  } else if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) toHost({ type: 'listen' });
  else return;
  e.preventDefault();
});

addEventListener('error', (e) =>
  toHost({ type: 'report', text: `${e.message} (${e.filename}:${e.lineno})` }),
);
addEventListener('unhandledrejection', (e) =>
  toHost({ type: 'report', text: String(e.reason?.stack ?? e.reason) }),
);

createRoot(document.querySelector('#root')!).render(<App knight={knight} />);
Object.assign(window, { knight });

await Promise.all([knight.load(), knight.start()]);
if (hosted) toHost({ type: 'ready' });
