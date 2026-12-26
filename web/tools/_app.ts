import { open } from './browser.ts';

const [SP, feed, out, ...steps] = process.argv.slice(2);
const s = await open('http://localhost:5317/', {
  feed: `${SP}/feeds/${feed}.mjpeg`,
  width: 1600,
  height: 900,
});
await s.page
  .waitForFunction(() => (window as any).knight?.vision.state === 'live', null, { timeout: 25000 })
  .catch(() => console.log('never live'));
await s.page.waitForTimeout(3200);
for (const step of steps) {
  const [name, js, wait] = step.split('|');
  if (js) await s.page.evaluate(js);
  await s.page.waitForTimeout(Number(wait ?? 900));
  await s.page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
}
console.log(
  await s.page.evaluate(() => {
    const k = (window as any).knight;
    return `fps ${k.pace.rate.toFixed(1)} late ${k.pace.late}/${k.pace.frames} quality ${k.stage.quality} cost ${k.vision.meters.render.quantile(0.5).toFixed(1)}/${k.vision.meters.render.quantile(0.95).toFixed(1)}ms delay ${k.delay.toFixed(0)} hands ${k.vision.meters.hands.quantile(0.5).toFixed(1)}/${k.vision.meters.hands.quantile(0.95).toFixed(1)} capture ${k.vision.meters.capture.rate(performance.timeOrigin + performance.now()).toFixed(1)}`;
  }),
);
if (s.problems.length || s.outside.length)
  console.log([...new Set(s.problems)].slice(0, 8).join('\n').slice(0, 2500), s.outside.slice(0, 5));
await s.browser.close();
