import { beforeEach, expect, it, vi } from 'vitest';

const kept: Record<string, string> = {};
vi.stubGlobal('localStorage', {
  getItem: (k: string) => kept[k] ?? null,
  setItem: (k: string, v: string) => {
    kept[k] = v;
  },
});
const { change, get } = await import('../src/app/store.ts');
const saved = () => JSON.parse(Object.values(kept)[0]!);

beforeEach(() => change({ worn: true, voice: true, volume: 0.7 }));

it('remembers what somebody chose', () => {
  change({ worn: false });
  expect(get().settings.worn).toBe(false);
  expect(saved().worn).toBe(false);
});

it('forgets at the next start what an order changed', () => {
  change({ worn: false }, true);
  change({ voice: false }, true);
  change({ volume: 0.3 });
  expect(get().settings).toMatchObject({ worn: false, voice: false, volume: 0.3 });
  expect(saved()).toMatchObject({ worn: true, voice: true, volume: 0.3 });
  // A choice afterwards counts again.
  change({ worn: false });
  expect(saved()).toMatchObject({ worn: false, voice: true });
});
