import { FilesetResolver } from '@mediapipe/tasks-vision';

/** Loads the inference engine once and lets several models share it. */
export async function loadEngine(base: string) {
  const files = await FilesetResolver.forVisionTasks(`${base}static/wasm`, true);
  await import(/* @vite-ignore */ files.wasmLoaderPath);
  // The library forgets the engine after the first model. Keep handing it out.
  const engine = Reflect.get(self, 'ModuleFactory');
  Object.defineProperty(self, 'ModuleFactory', {
    configurable: true,
    get: () => engine,
    set: () => undefined,
  });
  return files;
}
