import { set } from '../app/store.ts';
import { Tool } from './App.tsx';
import { Close } from './icons.tsx';

const SIGNS: [string, string, string][] = [
  ['point', 'Point', 'Moves the pointer. In Knight it reaches every button.'],
  ['pinch', 'Pinch and let go', 'Clicks. Twice is a double click. Keep pinching to drag.'],
  ['middle', 'Thumb to middle finger', 'Right click.'],
  ['two', 'Two fingers up', 'Move them up or down to scroll.'],
  [
    'three',
    'Three fingers, one second',
    'Shows or hides the keyboard. Change the gap between thumb and index finger to zoom.',
  ],
  [
    'open',
    'Open palm',
    'Pauses the pointer. Facing the camera, it charges the palm light. Push forward to fire.',
  ],
  ['v', 'V sign, one and a half seconds', 'Takes control of Windows.'],
  ['fist', 'Fist', 'Gives control back. So do Esc, or no hand in view for two seconds.'],
];

const PHRASES: [string, string][] = [
  ['“Suit up”', 'The whole suit closes around you. “Suit down” takes it off. Works without my name.'],
  ['“Stealth finish”', 'Or midnight, crimson, steel, hologram.'],
  ['“Fire”', 'Fires the palm light.'],
  ['“Take control”', 'Your hand becomes the mouse. “Stop” ends it.'],
  ['“Open Spotify”', 'Starts any program you have installed.'],
  ['“Search for …”', 'Opens your browser with the search.'],
  ['“Type …”', 'Types it where the cursor is.'],
  [
    '“Take dictation”',
    'Types everything you say until “stop dictation”. “Scratch that” removes the last sentence.',
  ],
  ['“Scroll down”, “Undo”, “Next tab”', 'Clicks, keys and window commands.'],
  ['“Volume up”, “Pause”', 'Music and sound.'],
  ['“Show me gold”', 'Opens an element in the lab.'],
  ['“What do you see?”', 'Knight describes what the camera shows.'],
  ['“How many fingers?”', 'Counts them.'],
  ['“Dictate in Hindi”', 'Or Gujarati. Needs an OpenAI key, see Settings.'],
  ['“Camera off”', 'Closes the camera. “Camera on” opens it.'],
  ['“Go to sleep”', 'Stops listening until you press the microphone.'],
];

export function Guide() {
  return (
    <section className="guide" aria-label="Gestures and commands">
      <header>
        <h1>Hands and voice</h1>
        <Tool label="Close" onClick={() => set({ panel: null })}>
          <Close />
        </Tool>
      </header>
      <div className="scroll">
        <div>
          <h2>Gestures</h2>
          <div className="signs">
            {SIGNS.map(([file, name, text]) => (
              <div className="sign" key={file}>
                <img src={`static/signs/${file}.webp`} alt="" />
                <strong>{name}</strong>
                <small>{text}</small>
              </div>
            ))}
          </div>
        </div>
        <div>
          <h2>Say</h2>
          <ul className="phrases">
            {PHRASES.map(([say, does]) => (
              <li key={say}>
                {say}
                <span>{does}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
