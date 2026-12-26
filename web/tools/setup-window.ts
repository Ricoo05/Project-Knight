// Draws the background of the setup window, once for each size of the Windows display settings.
//
//   node tools/setup-window.ts
//
// The setup runs before anything is installed, with nothing but Python's own window toolkit.
// That one draws neither light nor smooth slanted lines, so the picture brings them along.
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const W = 620;
const H = 452;
const SCALES = [100, 125, 150, 200];
const FONT = readFileSync(new URL('../../app/static/fonts/saira.woff2', import.meta.url)).toString('base64');

const polar = (cx: number, cy: number, r: number, turn: number) => {
  const a = (turn - 0.25) * 2 * Math.PI;
  return `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
};
const arc = (cx: number, cy: number, r: number, from: number, to: number) =>
  `M${polar(cx, cy, r, from)} A${r} ${r} 0 ${to - from > 0.5 ? 1 : 0} 1 ${polar(cx, cy, r, to)}`;
const ticks = (cx: number, cy: number, r0: number, r1: number, n: number) =>
  Array.from({ length: n }, (_, i) => `M${polar(cx, cy, r0, i / n)} L${polar(cx, cy, r1, i / n)}`).join('');

const m = 12;
const c = 24;
const [R, B] = [W - m, H - m];
const frame = `M${m + c} ${m} H${R - c} L${R} ${m + c} V${B - c} L${R - c} ${B} H${m + c} L${m} ${B - c} V${m + c} Z`;
const corners = [
  `M${m} ${m + c} L${m + c} ${m}`,
  `M${R - c} ${m} L${R} ${m + c}`,
  `M${R} ${B - c} L${R - c} ${B}`,
  `M${m + c} ${B} L${m} ${B - c}`,
].join('');
const [x, y] = [68, 64];

const page = `<!doctype html><style>
@font-face { font-family: Saira; src: url(data:font/woff2;base64,${FONT}); font-weight: 100 900; font-stretch: 50% 125% }
body { margin: 0; background: #030b17 }
text { font-family: Saira; font-stretch: 112%; fill: #edf8ff }
</style>
<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" fill="none" xmlns="http://www.w3.org/2000/svg">
<defs>
  <linearGradient id="glass" x2="0" y2="1"><stop stop-color="#0a3466"/><stop offset=".32" stop-color="#051c3a"/><stop offset="1" stop-color="#030b17"/></linearGradient>
  <radialGradient id="light" cx="${x}" cy="${y}" r="230" gradientUnits="userSpaceOnUse"><stop stop-color="#2f8bff" stop-opacity=".34"/><stop offset="1" stop-color="#2f8bff" stop-opacity="0"/></radialGradient>
  <filter id="glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3.2" result="a"/><feMerge><feMergeNode in="a"/><feMergeNode in="a"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<path d="${frame}" fill="url(#glass)"/><path d="${frame}" fill="url(#light)"/>
<g filter="url(#glow)" stroke="#359fff" stroke-width="1.3"><path d="${frame}"/></g>
<g filter="url(#glow)" stroke="#9bd8ff" stroke-width="3"><path d="${corners}"/><path d="M${W / 2 - 60} ${m} H${W / 2 + 60} M${W / 2 - 60} ${B} H${W / 2 + 60}"/></g>
<path d="${Array.from({ length: 91 }, (_, i) => `M${m + 44 + (i * (W - 2 * m - 88)) / 90} ${m + 5} v${i % 5 ? 3 : 6}`).join('')}" stroke="#6eb2f6" stroke-opacity=".5"/>
<g filter="url(#glow)">
  <circle cx="${x}" cy="${y}" r="24" fill="#041730" stroke="#359fff" stroke-width="1.2"/>
  <path d="${arc(x, y, 29, 0.03, 0.22)}${arc(x, y, 29, 0.53, 0.72)}" stroke="#9bd8ff" stroke-width="3.4"/>
  <path d="${arc(x, y, 29, 0.28, 0.47)}${arc(x, y, 29, 0.78, 0.97)}" stroke="#359fff" stroke-width="2"/>
</g>
<path d="${ticks(x, y, 33, 36, 60)}" stroke="#6eb2f6" stroke-opacity=".7"/>
<g transform="translate(${x - 14.5} ${y - 15}) scale(.455)">
  <path d="M9.5 11.5 15 6.8 23 5 32 4.6 41 5 49 6.8 54.5 11.5 57 35 32 63 7 35Z" fill="#edf8ff"/>
  <path d="M9 24.8 29 27.6V34.6L9 31.8ZM55 24.8 35 27.6V34.6L55 31.8Z" fill="#041730"/><path d="M32 40V63" stroke="#041730" stroke-width="3"/>
</g>
<text x="116" y="66" font-size="27" font-weight="620">Knight</text>
<path d="M117 80 H${W - 36}" stroke="#359fff" stroke-opacity=".75"/><path d="M117 80 H176" stroke="#9bd8ff" stroke-width="2.6"/>
</svg>`;

const browser = await chromium.launch({ channel: 'chrome' });
for (const scale of SCALES) {
  const tab = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: scale / 100 });
  await tab.setContent(page);
  await tab.evaluate(() => document.fonts.load('620 27px Saira'));
  const path = fileURLToPath(new URL(`../../knight/setup/window-${scale}.png`, import.meta.url));
  await tab.screenshot({ path });
  console.log(`window-${scale}.png`, statSync(path).size);
}
await browser.close();
