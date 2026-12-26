// What matter is made of: the facts, and the calculations behind the pictures.

import data from './elements.json' with { type: 'json' };

export interface Element {
  z: number;
  symbol: string;
  name: string;
  family: string;
  /** Column and row in the table. Rows 8 and 9 hold the two long series. */
  x: number;
  y: number;
  /** Protons and neutrons of one well-known isotope. */
  mass: number;
  shells: number[];
  config: string;
  weight: string;
  state: string;
  /** The state was calculated, never observed. */
  expected?: boolean;
  negative: number | null;
  /** Picometres, electronvolts and kelvin. */
  radius: number | null;
  ionization: number | null;
  affinity: number | null;
  melt: number | null;
  boil: number | null;
  oxidation: string;
  discovered: string;
}

export const ELEMENTS = data as unknown as Element[];
export const bySymbol = new Map(ELEMENTS.map((e) => [e.symbol, e]));

export type Kind = 'atom' | 'nucleus' | 'orbital' | 'molecule' | Particle;
export type Particle = 'proton' | 'neutron' | 'electron' | 'up' | 'down' | 'gluon';

export interface ParticleFacts {
  name: string;
  symbol: string;
  family: string;
  charge: string;
  spin: string;
  energy: string;
  text: string;
}

export const PARTICLES: Record<Particle, ParticleFacts> = {
  proton: {
    name: 'Proton',
    symbol: 'p⁺',
    family: 'Baryon',
    charge: '+1 e',
    spin: '½',
    energy: '938.272 MeV',
    text: 'Two up quarks and one down quark. Their charges add up to +1. The quarks themselves make up only about one percent of its mass. The rest is the energy of the field that holds them together.',
  },
  neutron: {
    name: 'Neutron',
    symbol: 'n',
    family: 'Baryon',
    charge: '0',
    spin: '½',
    energy: '939.565 MeV',
    text: 'One up quark and two down quarks. Their charges cancel out. Alone, outside a nucleus, a neutron lasts about a quarter of an hour before it turns into a proton, an electron and an antineutrino.',
  },
  electron: {
    name: 'Electron',
    symbol: 'e⁻',
    family: 'Lepton',
    charge: '−1 e',
    spin: '½',
    energy: '0.511 MeV',
    text: 'Bound by the charge of the nucleus. It has no path and no fixed place, only a chance of being found here or there. Nobody has ever found anything smaller inside it.',
  },
  up: {
    name: 'Up quark',
    symbol: 'u',
    family: 'Quark',
    charge: '+⅔ e',
    spin: '½',
    energy: 'about 2.2 MeV',
    text: 'One of the two quarks that ordinary matter is made of. Quarks are never found alone: pull two apart and the energy you spend creates new ones.',
  },
  down: {
    name: 'Down quark',
    symbol: 'd',
    family: 'Quark',
    charge: '−⅓ e',
    spin: '½',
    energy: 'about 4.7 MeV',
    text: 'Slightly heavier than the up quark, which is why the neutron is heavier than the proton. In radioactive beta decay a down quark turns into an up quark.',
  },
  gluon: {
    name: 'Gluon',
    symbol: 'g',
    family: 'Force carrier',
    charge: '0',
    spin: '1',
    energy: '0',
    text: 'Carries the strong force between quarks. Light does not attract light, but gluons attract each other. That is why the force does not fade with distance and quarks cannot escape.',
  },
};

export const quarks = (kind: 'proton' | 'neutron'): Particle[] =>
  kind === 'proton' ? ['up', 'up', 'down'] : ['up', 'down', 'down'];

export interface Subshell {
  n: number;
  l: number;
  label: string;
  count: number;
}

export function subshells(e: Element): Subshell[] {
  const core = /^\[(\w+)\]/.exec(e.config)?.[1];
  const list = core ? subshells(bySymbol.get(core)!) : [];
  for (const [, n, l, count] of e.config.matchAll(/(\d)([spdf])(\d+)/g))
    list.push({ n: +n!, l: 'spdf'.indexOf(l!), label: n! + l!, count: +count! });
  return list;
}

/** Radius of a nucleus in femtometres. */
export const nuclearRadius = (mass: number) => 1.2 * Math.cbrt(mass);

/** How large the nucleus would be, in millimetres, in an atom as wide as a football pitch is long. */
export function pitch(e: Element) {
  return e.radius ? ((2 * nuclearRadius(e.mass) * 1e-15) / (2 * e.radius * 1e-12)) * 105 * 1000 : null;
}

// -- molecules --------------------------------------------------------------------------------------------------

export interface Molecule {
  name: string;
  formula: string;
  text: string;
  atoms: { symbol: string; at: [number, number, number] }[];
  bonds: [number, number][];
}

type V3 = [number, number, number];
const TETRA: V3[] = [
  [1, 1, 1],
  [-1, -1, 1],
  [-1, 1, -1],
  [1, -1, -1],
];
const OCTA: V3[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];
const TRI: V3[] = [
  [1, 0, 0],
  [-0.5, 0.866, 0],
  [-0.5, -0.866, 0],
];

function around(
  name: string,
  formula: string,
  text: string,
  centre: string,
  mate: string,
  directions: V3[],
): Molecule {
  return {
    name,
    formula,
    text,
    atoms: [
      { symbol: centre, at: [0, 0, 0] },
      ...directions.map(([x, y, z]) => {
        const n = Math.hypot(x, y, z);
        return { symbol: mate, at: [x / n, y / n, z / n] as V3 };
      }),
    ],
    bonds: directions.map((_, i) => [0, i + 1]),
  };
}

const PAIRS: Record<string, string> = {
  F: 'The most reactive of all elements. It attacks almost everything, even glass.',
  Cl: 'A yellow-green gas. Tiny amounts of chlorine compounds keep drinking water safe.',
  Br: 'One of only two elements that are liquid at room temperature. The other is mercury.',
  I: 'Dark crystals that turn into violet vapour when they are warmed.',
};

export function molecule(symbol: string): Molecule | null {
  switch (symbol) {
    case 'H':
    case 'O':
      return around(
        'Water',
        'H₂O',
        'Bent at 104.5°. The bend gives one side a slight charge, so water molecules cling to each other. That is why water is liquid at all.',
        'O',
        'H',
        [
          [0.79, -0.612, 0],
          [-0.79, -0.612, 0],
        ],
      );
    case 'C':
      return around(
        'Carbon dioxide',
        'CO₂',
        'A straight line. What you breathe out and what plants build themselves from.',
        'C',
        'O',
        OCTA.slice(0, 2),
      );
    case 'N':
      return around(
        'Ammonia',
        'NH₃',
        'A flat pyramid. Fertiliser made from ammonia feeds about half of the people on Earth.',
        'N',
        'H',
        TRI.map(([x, z]) => [x, -0.38, z]),
      );
    case 'Si':
      return around(
        'Silane',
        'SiH₄',
        'A gas that catches fire in air. Computer chips are made with it.',
        'Si',
        'H',
        TETRA,
      );
    case 'B':
      return around(
        'Boron trifluoride',
        'BF₃',
        'Completely flat, with 120° between its bonds.',
        'B',
        'F',
        TRI,
      );
    case 'S':
      return around(
        'Sulfur hexafluoride',
        'SF₆',
        'A heavy gas that insulates high-voltage switches. It makes your voice deep, the opposite of helium.',
        'S',
        'F',
        OCTA,
      );
    case 'P':
      return around(
        'Phosphine',
        'PH₃',
        'A poisonous gas with the same shape as ammonia, but a sharper angle of 93.5°.',
        'P',
        'H',
        TRI.map(([x, z]) => [x, -0.66, z]),
      );
    case 'Xe':
      return around(
        'Xenon difluoride',
        'XeF₂',
        'Proof that noble gases can form compounds after all. Chemists thought it impossible until 1962.',
        'Xe',
        'F',
        OCTA.slice(0, 2),
      );
    case 'F':
    case 'Cl':
    case 'Br':
    case 'I': {
      const name = bySymbol.get(symbol)!.name;
      return around(name, `${symbol}₂`, PAIRS[symbol]!, symbol, symbol, [[1, 0, 0]]);
    }
    case 'Fe': {
      const directions: V3[] = [...TRI, [0, 0, 1], [0, 0, -1]];
      const m = around(
        'Iron pentacarbonyl',
        'Fe(CO)₅',
        'A liquid made of iron and carbon monoxide. Heat splits it into very pure iron powder.',
        'Fe',
        'C',
        directions,
      );
      directions.forEach(([x, y, z], i) => {
        m.atoms.push({ symbol: 'O', at: [x * 1.65, y * 1.65, z * 1.65] });
        m.bonds.push([i + 1, i + 6]);
      });
      return m;
    }
    default:
      return null;
  }
}

/** Colours that chemists use for atoms, linear. */
export const ATOM_COLOURS: Record<string, V3> = {
  H: [0.75, 0.8, 0.82],
  C: [0.035, 0.04, 0.045],
  N: [0.03, 0.09, 0.62],
  O: [0.62, 0.012, 0.01],
  F: [0.12, 0.5, 0.1],
  Cl: [0.05, 0.42, 0.05],
  Br: [0.26, 0.025, 0.01],
  I: [0.13, 0.01, 0.24],
  S: [0.75, 0.5, 0.02],
  B: [0.72, 0.3, 0.2],
  Si: [0.4, 0.28, 0.16],
  P: [0.75, 0.2, 0.01],
  Fe: [0.5, 0.15, 0.03],
  Xe: [0.05, 0.3, 0.38],
};

// -- where electrons can be found ---------------------------------------------------------------------------------

/** A small repeatable random generator, so that a model looks the same each time. */
export function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function laguerre(k: number, a: number, x: number) {
  if (k === 0) return 1;
  let p = 1;
  let q = 1 + a - x;
  for (let j = 2; j <= k; j++) {
    const next = ((2 * j - 1 + a - x) * q - (j - 1 + a) * p) / j;
    p = q;
    q = next;
  }
  return q;
}

function legendre(l: number, c: number) {
  if (l === 0) return 1;
  if (l === 1) return c;
  return l === 2 ? (3 * c * c - 1) / 2 : (c * (5 * c * c - 3)) / 2;
}

/**
 * Points spread like the electron of a hydrogen-like orbital with m = 0: distance after R² r², direction after Y².
 * They go into `at`, and the sign of the wave at each of them into `sign`. All of them together take longer than one
 * picture lasts, so this returns a function that works out the next few and says how many there are. Their order is
 * random: every part of the cloud has the shape of the whole.
 */
export function orbital({ n, l }: Subshell, size: number, at: Float32Array, sign: Float32Array) {
  const random = dice(132 + n * 7 + l);
  const steps = 2048;
  const reach = 6 * n + 9;
  const sum = new Float64Array(steps);
  for (let i = 1; i < steps; i++) {
    const rho = (i * reach) / steps;
    sum[i] = sum[i - 1]! + Math.exp(-rho) * rho ** (2 * l + 2) * laguerre(n - l - 1, 2 * l + 1, rho) ** 2;
  }
  const all = sum[steps - 1]!;
  let ready = 0;
  const point = (i: number) => {
    const want = random() * all;
    let low = 0;
    let high = steps - 1;
    while (high - low > 1) {
      const mid = (low + high) >> 1;
      if (sum[mid]! < want) low = mid;
      else high = mid;
    }
    const rho = ((high - random()) * reach) / steps;
    let c: number;
    let y: number;
    do {
      c = 2 * random() - 1;
      y = legendre(l, c);
    } while (random() > y * y);
    const r = (size * 1.1 * rho) / (4 * n + 3);
    const a = 2 * Math.PI * random();
    const flat = r * Math.sqrt(1 - c * c);
    at[i * 3] = flat * Math.cos(a);
    at[i * 3 + 1] = r * c;
    at[i * 3 + 2] = flat * Math.sin(a);
    sign[i] = y * laguerre(n - l - 1, 2 * l + 1, rho) > 0 ? 1 : -1;
  };
  return (some: number) => {
    const end = Math.min(sign.length, ready + some);
    while (ready < end) point(ready++);
    return ready;
  };
}

/** The places where balls of the same size can lie as close as possible, from the middle outwards. */
const PLACES: V3[] = [];
for (let x = -7; x <= 7; x++)
  for (let y = -7; y <= 7; y++)
    for (let z = -7; z <= 7; z++) if ((x + y + z) % 2 === 0) PLACES.push([x, y, z]);
PLACES.sort((a, b) => a[0] ** 2 + a[1] ** 2 + a[2] ** 2 - b[0] ** 2 - b[1] ** 2 - b[2] ** 2);

/** Close-packed balls of radius 1 around the origin. */
export function pack(count: number): V3[] {
  const some = PLACES.slice(0, count);
  const centre = some.reduce<V3>(
    (s, p) => [s[0] + p[0] / count, s[1] + p[1] / count, s[2] + p[2] / count],
    [0, 0, 0],
  );
  return some.map(([x, y, z]) => [
    (x - centre[0]) * Math.SQRT2,
    (y - centre[1]) * Math.SQRT2,
    (z - centre[2]) * Math.SQRT2,
  ]);
}
