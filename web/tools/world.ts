// Makes src/visor/coast.ts: the coastlines of the small world map, from Natural Earth (public domain) as packed in
// world-atlas. Run it only to change the detail: npm install --no-save world-atlas@2 && node tools/world.ts
import { readFileSync, writeFileSync } from 'node:fs';

interface Topology {
  arcs: [number, number][][];
  transform: { scale: [number, number]; translate: [number, number] };
}
const file = new URL('../node_modules/world-atlas/land-110m.json', import.meta.url);
const world = JSON.parse(readFileSync(file, 'utf8')) as Topology;
const DETAIL = 1.15;

const lines = world.arcs.map((arc) => {
  let x = 0;
  let y = 0;
  return arc.map(([dx, dy]) => {
    x += dx;
    y += dy;
    const { scale, translate } = world.transform;
    return [x * scale[0] + translate[0], y * scale[1] + translate[1]] as const;
  });
});

type Point = readonly [number, number];
/** Leaves out points that lie almost on the line between their neighbours (Douglas and Peucker). */
function simple(points: readonly Point[]): readonly Point[] {
  if (points.length < 3) return points;
  const [a, b] = [points[0]!, points.at(-1)!];
  const n = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0;
  let at = 0;
  points.forEach((p, i) => {
    const d = n
      ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / n
      : Math.hypot(p[0] - a[0], p[1] - a[1]);
    if (d > far) [far, at] = [d, i];
  });
  if (far < DETAIL) return [a, b];
  return [...simple(points.slice(0, at + 1)).slice(0, -1), ...simple(points.slice(at))];
}

const kept = lines
  .filter((l) => {
    const xs = l.map((p) => p[0]);
    const ys = l.map((p) => p[1]);
    // Small islands would only be specks, and the south pole stretches along the whole edge of a flat map.
    return Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) > 5 && Math.max(...ys) > -58;
  })
  .map((l) => simple(l).flatMap(([x, y]) => [Math.round(x), Math.round(y)]));

const count = kept.reduce((n, l) => n + l.length / 2 - 1, 0);
writeFileSync(
  new URL('../src/visor/coast.ts', import.meta.url),
  `// Made by tools/world.ts from Natural Earth, which is in the public domain.
// Every line is a row of longitudes and latitudes in degrees. ${count} pieces in all.

// biome-ignore format: data
export const COAST: readonly (readonly number[])[] = ${JSON.stringify(kept)};
`,
);
console.log(kept.length, 'lines,', count, 'pieces');
