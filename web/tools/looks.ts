// Screenshots of the bench page: node tools/looks.ts <out folder> name=query name=query ...
import { open } from './browser.ts';

const [out, ...shots] = process.argv.slice(2);
const s = await open('http://localhost:5317/dev/looks.html?hands=backs', { width: 1600, height: 900 });
for (const shot of shots) {
  const [name, ...rest] = shot.split(':');
  await s.page.goto(`http://localhost:5317/dev/looks.html?${rest.join(':')}`);
  await s.page
    .waitForFunction(() => document.title === 'ready', null, { timeout: 15000 })
    .catch(() => console.log(name, 'not ready'));
  await s.page.screenshot({ path: `${out}/${name}.jpg`, type: 'jpeg', quality: 88 });
}
if (s.problems.length) console.log([...new Set(s.problems)].slice(0, 6).join('\n').slice(0, 3000));
await s.browser.close();
