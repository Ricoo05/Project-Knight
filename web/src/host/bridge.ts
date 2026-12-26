// The line to the Windows program around the page. In an ordinary browser there is none, and the parts that need
// Windows switch themselves off.

export type ToHost =
  | { type: 'ready' }
  | { type: 'beat'; hands: number }
  | { type: 'move'; x: number; y: number }
  | { type: 'click' | 'right' | 'down' | 'up' | 'keyboard' }
  | { type: 'scroll' | 'zoom'; step: number }
  | { type: 'arm'; on: boolean; why: string }
  | { type: 'window'; op: 'mini' | 'studio' | 'side' | 'immersive' | 'minimize' | 'close' }
  | { type: 'audio'; pcm: string }
  | { type: 'listen'; on: boolean; push?: boolean }
  | { type: 'say'; text: string }
  | { type: 'hush' }
  | { type: 'command'; name: string; value?: string | number }
  | { type: 'key'; action: 'set' | 'clear' }
  | { type: 'report'; text: string };

export type FromHost =
  | { type: 'hello'; version: string; voice: boolean; key: boolean; reply?: boolean }
  | { type: 'armed'; on: boolean; why: string }
  | { type: 'window'; compact: boolean; immersive: boolean }
  | { type: 'voice'; state: string; detail?: string }
  | { type: 'heard'; text: string; final: boolean }
  | { type: 'reply'; text: string; id: number }
  | { type: 'speech'; id: number; wav: string; last: boolean }
  | { type: 'do'; name: string; value?: string }
  | { type: 'power'; percent: number; charging: boolean }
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
