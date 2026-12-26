// Pictures of the gestures for the guide, taken from the armour itself: node tools/signs.ts <out folder>
import { open } from './browser.ts';

const [out] = process.argv.slice(2);
const s = await open('http://localhost:5317/dev/looks.html?hands=sign&power=0.5', {
  width: 640,
  height: 640,
});
await s.page.waitForFunction(() => document.title === 'ready', null, { timeout: 15000 });
await s.page.evaluate(() => {
  (window as any).stage.ground = false;
});
for (const name of ['point', 'pinch', 'middle', 'two', 'v', 'three', 'open', 'fist']) {
  await s.page.evaluate((n) => (window as any).showSign(n), name);
  await s.page.waitForTimeout(500);
  await s.page.screenshot({ path: `${out}/${name}.png` });
}
if (s.problems.length) console.log([...new Set(s.problems)].slice(0, 4).join('\n').slice(0, 2000));
await s.browser.close();
