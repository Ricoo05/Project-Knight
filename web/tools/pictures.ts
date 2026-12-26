// Takes the pictures of the README while `npm run dev` runs: node tools/pictures.ts <recording.mjpeg> <out folder>
// Only the movement of the hands comes from the recording. Its image is replaced by an empty room, so nobody is in
// the pictures, and the readings of the computer are samples.
import { open } from './browser.ts';

const [feed, out] = process.argv.slice(2);
const s = await open('http://localhost:5317/', { feed, width: 1536, height: 786, ratio: 1.25, zone: 'UTC' });
const { page } = s;
type Page = any;

await page.evaluate(async () => {
  const w = window as Page;
  const find = (path: string) =>
    import(
      performance
        .getEntriesByType('resource')
        .map((r) => r.name)
        .find((name) => name.includes(path))!
    );
  const { pretend } = await find('/src/host/bridge.ts');
  Object.assign(w, {
    pretend,
    store: await find('/src/app/store.ts'),
    lab: (await find('/src/lab/lab.ts')).useLab,
  });

  const room = new OffscreenCanvas(1280, 720);
  const g = room.getContext('2d')!;
  const wall = g.createRadialGradient(640, 250, 40, 640, 330, 820);
  wall.addColorStop(0, '#5d6570');
  wall.addColorStop(0.55, '#2c323b');
  wall.addColorStop(1, '#0d1116');
  g.fillStyle = wall;
  g.fillRect(0, 0, 1280, 720);
  const { vision } = w.knight;
  const receive = vision.receive.bind(vision);
  vision.receive = (data: { frame: VideoFrame }) => {
    const frame = new VideoFrame(room, { timestamp: data.frame.timestamp });
    data.frame.close();
    receive({ ...data, frame });
  };

  pretend({ type: 'hello', version: '2.0.0', voice: true, key: false });
  pretend({ type: 'voice', state: 'idle' });
  pretend({ type: 'power', percent: 82, charging: true });
  const tell = () => {
    const beat = Date.now() / 1700;
    const cores = Array.from({ length: 12 }, (_, i) => 0.24 + 0.2 * Math.sin(beat + i * 1.7));
    const [used, total] = [9.4 * 2 ** 30, 15.8 * 2 ** 30];
    pretend({ type: 'machine', cores, used, total, card: { load: 0.34, heat: 61 }, down: 1.24e6, up: 8.6e4 });
  };
  tell();
  setInterval(tell, 1000);
});
await page.waitForFunction(() => (window as Page).knight.vision.state === 'live', null, { timeout: 40000 });
await page.waitForTimeout(5000);

async function shot(name: string, js: string, wait: number) {
  await page.evaluate(js);
  await page.waitForTimeout(wait);
  await page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 92 });
}
await shot('suit', `store.set({ mode: 'suit' })`, 1200);
await shot('hologram', `store.set({ mode: 'hologram' })`, 1800);
await shot('vision', `store.set({ mode: 'vision' })`, 1600);
await shot('elements', `store.set({ mode: 'elements' })`, 1500);
await shot('atom', `knight.lab.open(26)`, 2600);
await page.setViewportSize({ width: 292, height: 372 });
await shot(
  'control',
  `store.set({ mode: 'suit' }); pretend({ type: 'window', compact: true, immersive: false }); store.set({ armed: true })`,
  1800,
);
if (s.problems.length) console.log([...new Set(s.problems)].join('\n').slice(0, 2000));
await s.browser.close();
