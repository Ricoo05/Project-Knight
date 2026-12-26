// Makes src/lab/elements.json from the periodic table of PubChem.
// Run: node tools/elements.ts [a downloaded copy of the table]
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

const TABLE = 'https://pubchem.ncbi.nlm.nih.gov/rest/pug/periodictable/JSON';

/** The first element of every period. */
const PERIODS = [1, 3, 11, 19, 37, 55, 87];

/** Protons and neutrons of the isotope that is drawn. This is not the standard atomic weight. */
// biome-ignore format: a table
const MASSES = [
  1, 4, 7, 9, 11, 12, 14, 16, 19, 20, 23, 24, 27, 28, 31, 32, 35, 40,
  39, 40, 45, 48, 51, 52, 55, 56, 59, 58, 63, 64, 69, 74, 75, 80, 79, 84,
  85, 88, 89, 90, 93, 98, 98, 102, 103, 106, 107, 114, 115, 120, 121, 130, 127, 132,
  133, 138, 139, 140, 141, 142, 145, 152, 153, 158, 159, 164, 165, 166, 169, 174, 175,
  180, 181, 184, 187, 192, 193, 195, 197, 202, 205, 208, 209, 209, 210, 222,
  223, 226, 227, 232, 231, 238, 237, 244, 243, 247, 247, 251, 252, 257, 258, 259, 266,
  267, 268, 269, 270, 269, 278, 281, 282, 285, 286, 289, 290, 293, 294, 294,
];

/** Electrons in every shell, from a configuration such as "[Ar]4s2 3d6". */
function shellsOf(config: string, cores: Map<string, number[]>) {
  const shells = [...(cores.get(config.match(/^\[(\w+)\]/)?.[1] ?? '') ?? [])];
  for (const [, shell, count] of config.matchAll(/(\d)[spdf](\d+)/g)) {
    const i = Number(shell) - 1;
    shells[i] = (shells[i] ?? 0) + Number(count);
  }
  return shells;
}

/** Column and row in the usual table, with the two long rows below it. */
function placeOf(z: number) {
  const period = PERIODS.filter((first) => first <= z).length;
  let x = z - PERIODS[period - 1]! + 1;
  let y = period;
  if (period === 1 && x === 2) x = 18;
  if ((period === 2 || period === 3) && x >= 3) x += 10;
  if (period >= 6 && x >= 3) {
    if (x <= 17) y = period + 2;
    else x -= 14;
  }
  return { x, y };
}

/** Some elements have never been seen in an amount that has a state. */
const GUESS = /^Expected to be an? /;

/** Not everything has been measured for every element. */
const number = (cell: string | undefined) => (cell ? Number(cell) : null);

const source = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(TABLE)).text();
const rows = (JSON.parse(source) as { Table: { Row: { Cell: string[] }[] } }).Table.Row;
const cores = new Map<string, number[]>();
const elements = rows.map(({ Cell: c }) => {
  const [z, symbol, name, config] = [Number(c[0]), c[1]!, c[2]!, c[5]!];
  const shells = shellsOf(config, cores);
  assert.equal(
    shells.reduce((sum, n) => sum + n, 0),
    z,
    `${name}: the shells do not hold all electrons`,
  );
  cores.set(symbol, shells);
  return {
    ...{ z, symbol, name, family: c[15], ...placeOf(z), mass: MASSES[z - 1], shells },
    config: config.replace(/\]\s*/, '] '),
    weight: c[3],
    state: c[11]!.replace(GUESS, '').toLowerCase(),
    ...(GUESS.test(c[11]!) && { expected: true }),
    ...{ negative: number(c[6]), radius: number(c[7]), ionization: number(c[8]), affinity: number(c[9]) },
    ...{ melt: number(c[12]), boil: number(c[13]), oxidation: c[10], discovered: c[16] },
  };
});
assert.equal(elements.length, 118);
assert.equal(new Set(elements.map((e) => `${e.x},${e.y}`)).size, 118, 'two elements in one place');
const file = new URL('../src/lab/elements.json', import.meta.url);
writeFileSync(file, `[\n${elements.map((e) => JSON.stringify(e)).join(',\n')}\n]\n`);
console.log(`${elements.length} elements`);
