// The line to the Windows program around the page. In an ordinary browser there is none, and the parts that need
// Windows switch themselves off.

export type ToHost =
  | { type: 'ready' }
  | { type: 'beat'; hands: number }
  /** Both 0 to 1 across the main screen. `grip` is how far a click is, `hold` how far a held pose. */
  | { type: 'move'; x: number; y: number; grip: number; hold: number }
  | { type: 'click' | 'right' | 'down' | 'up' | 'keyboard' }
  | { type: 'scroll' | 'zoom'; step: number }
  | { type: 'arm'; on: boolean; why: string }
  | { type: 'window'; op: 'mini' | 'studio' | 'side' | 'immersive' | 'minimize' | 'close' | 'setup' }
  /** 16 kHz, 16 bit, one channel. */
  | { type: 'audio'; pcm: string }
  /** The next sentence is for Knight, even without its name. */
  | { type: 'listen' }
  | { type: 'say'; text: string }
  | { type: 'said'; id: number }
  | { type: 'setting'; name: string; value: string | boolean }
  | {
      type: 'scene';
      live: boolean;
      face: boolean;
      hands: { side: string; sign: string; fingers: number; distance: number }[];
      objects: string[];
      fps: number;
      inference: number;
    }
  | { type: 'key'; action: 'set' | 'clear' }
  | { type: 'report'; text: string }
  /** How well everything runs, in numbers, for the log. */
  | { type: 'vitals'; text: string };

export type FromHost =
  | { type: 'hello'; version: string; voice: boolean; key: boolean }
  | { type: 'armed'; on: boolean; why: string }
  | { type: 'window'; compact: boolean; immersive: boolean }
  | { type: 'voice'; state: string }
  | { type: 'caption'; who: 'you' | 'knight'; text: string; final: boolean }
  | { type: 'speech'; id: number; pcm: string; rate: number; last: boolean }
  | { type: 'hush' }
  | { type: 'do'; name: string; value: string; count?: number }
  | { type: 'power'; percent: number; charging: boolean }
  /** How busy the computer is: every core 0 to 1, memory in bytes, the graphics card, network in bytes a second. */
  | {
      type: 'machine';
      cores: number[];
      used: number;
      total: number;
      card: { load: number; heat: number } | null;
      down: number;
      up: number;
    }
  | { type: 'key'; present: boolean };

interface WebViewBridge {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (e: { data: FromHost }) => void): void;
}

const webview = (window as unknown as { chrome?: { webview?: WebViewBridge } }).chrome?.webview;

export const hosted = !!webview;

export function toHost(message: ToHost) {
  webview?.postMessage(message);
}

const listeners = new Set<(message: FromHost) => void>();
webview?.addEventListener('message', ({ data }) => {
  for (const l of listeners) l(data);
});

export function fromHost(listener: (message: FromHost) => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Lets tests stand in for Windows. */
export function pretend(message: FromHost) {
  for (const l of listeners) l(message);
}
