import { createRoot } from 'react-dom/client';
import { Knight } from './app/knight.ts';
import { Sound } from './app/sound.ts';
import { get, useKnight } from './app/store.ts';
import { hosted, toHost } from './host/bridge.ts';
import { App } from './ui/App.tsx';
import './ui/style.css';

const knight = new Knight(
  document.querySelector<HTMLCanvasElement>('.world')!,
  document.querySelector<HTMLCanvasElement>('.instruments')!,
);
const sound = new Sound();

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
