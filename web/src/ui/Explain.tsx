// Click an instrument of the visor and it says in plain words what it shows.

import { useEffect } from 'react';
import { type NoteId, set, useKnight } from '../app/store.ts';
import { instruments, type Layout } from '../visor/layout.ts';
import { shrink, useApp } from './App.tsx';

const TEXT: Record<NoteId, [title: string, text: string]> = {
  processor: [
    'Processor',
    'How busy your computer is right now. Every bar is one part of the processor, the number is their average. Below is the graphics card, which finds your hands and draws the armour.',
  ],
  memory: [
    'Memory, battery and network',
    'The dial shows how much memory all programs use together. Next to it are the battery and what this computer receives and sends at the moment. Your camera picture never leaves it.',
  ],
  clock: ['Clock', 'The bright line under the date fills up once a minute.'],
  heading: ['Where you look', 'How far your head is turned away from the camera, in degrees.'],
  pitch: ['Head tilt', 'How far you look up or down, in degrees. The camera reads it from your face.'],
  world: [
    'Day and night',
    'Where the sun is up right now, worked out from the date and time. It stands straight above the orange ring. The dotted line marks your own time zone.',
  ],
  camera: [
    'Camera',
    'Pictures per second from your webcam. Delay is how old a picture is when you see it, Hands is the time it takes to find them, and Screen is how often all of this is drawn.',
  ],
  view: [
    'In view',
    'Everything the camera recognises at the moment, and how sure it is. None of it is stored.',
  ],
  depth: [
    'Distance',
    'How far your head (H) and your hands (L and R) are from the camera, from 20 centimetres at the bottom to 120 at the top.',
  ],
  left: [
    'Left hand',
    'Every arc is a finger, with the thumb inside. A full arc is a straight finger. The line in the middle shows how your hand is turned, and the outer ring fills while the light in your palm charges.',
  ],
  right: [
    'Right hand',
    'Every arc is a finger, with the thumb inside. A full arc is a straight finger. The line in the middle shows how your hand is turned, and the outer ring fills while the light in your palm charges.',
  ],
  voice: [
    'Voice',
    'The bars move with your voice, and with Knight’s when it answers. Say “Knight” first, then what you want. For a few seconds after an answer you can simply go on talking.',
  ],
  lens: [
    'The lens',
    'It stays on your eye. The white block shows how open your eyes are and shuts when you blink. The small dial shows where your head points. Knight measures your face, it does not know who you are.',
  ],
  scan: [
    'Face scan',
    'Your own face as 478 points, measured again for every picture, with what follows from them. The model turns so that you can see its depth.',
  ],
};

export function Explain({ layout, z }: { layout: Layout; z: number }) {
  const app = useApp();
  const mode = useKnight((s) => s.mode);
  const panel = useKnight((s) => s.panel);
  const live = useKnight((s) => s.camera === 'live');
  const note = useKnight((s) => s.note);

  useEffect(() => {
    // The lens moves with the eye, so it is found by asking the visor instead of by a button.
    const world = document.querySelector<HTMLCanvasElement>('.world')!;
    const click = (e: MouseEvent) => {
      const id = app.visor.face.touch(e.clientX, e.clientY);
      if (id) set({ note: { id, x: e.clientX, y: e.clientY, side: 'right' } });
    };
    world.addEventListener('click', click);
    return () => world.removeEventListener('click', click);
  }, [app]);

  useEffect(() => {
    if (!note) return;
    const close = () => set({ note: null });
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    const id = setTimeout(close, 6000 + TEXT[note.id][1].length * 45);
    addEventListener('pointerdown', close, true);
    addEventListener('keydown', key);
    return () => {
      clearTimeout(id);
      removeEventListener('pointerdown', close, true);
      removeEventListener('keydown', key);
    };
  }, [note]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a note belongs to the view it was opened in
  useEffect(() => set({ note: null }), [mode, panel]);

  return (
    <>
      {instruments(layout, mode, panel, live).map(({ id, box, side }) => (
        <button
          key={id}
          type="button"
          className="spot about-it"
          aria-label={`${TEXT[id][0]}: what is this?`}
          style={shrink(box, z)}
          onClick={() =>
            set({
              note: {
                id,
                side,
                x: side === 'right' ? box.left + box.width : box.left + (side === 'left' ? 0 : box.width / 2),
                y: side === 'above' ? box.top : side === 'below' ? box.top + box.height : box.top,
              },
            })
          }
          onPointerEnter={() => {
            app.visor.hot = `about ${id}`;
          }}
          onPointerLeave={() => {
            app.visor.hot = '';
          }}
        />
      ))}
      {note && (
        <div className="note" role="status" data-side={note.side} style={place(note, layout, z)}>
          <h2>{TEXT[note.id][0]}</h2>
          <p>{TEXT[note.id][1]}</p>
        </div>
      )}
    </>
  );
}

const WIDE = 310;

function place(note: { x: number; y: number; side: string }, layout: Layout, z: number): React.CSSProperties {
  const { side } = note;
  const { x, y, w, h } = shrink({ x: note.x, y: note.y, w: layout.w, h: layout.h }, z);
  const left =
    side === 'right'
      ? x + 16
      : side === 'left'
        ? x - WIDE - 16
        : Math.min(Math.max(x - WIDE / 2, 48), w - WIDE - 48);
  const at = { left: Math.min(Math.max(left, 16), w - WIDE - 16), width: WIDE };
  if (side === 'above') return { ...at, bottom: h - y + 14 };
  return { ...at, top: side === 'below' ? y + 14 : Math.min(Math.max(y, 70), h - 260) };
}
