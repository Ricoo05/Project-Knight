// The looks of the armour. Colours are linear RGB.

export type FinishName = 'midnight' | 'crimson' | 'steel' | 'stealth' | 'hologram';
export type Part = 'paint' | 'trim' | 'steel' | 'rubber' | 'glow' | 'light';
export const PARTS: readonly Part[] = ['paint', 'trim', 'steel', 'rubber', 'glow', 'light'];

type RGB = readonly [number, number, number];
/** Metal, roughness, clear lacquer, bare edges. */
type Surface = readonly [number, number, number, number];

export interface Finish {
  label: string;
  note: string;
  colours: Record<Part, RGB>;
  /** Trim of the body armour, where it differs from the gauntlets. */
  bodyTrim?: RGB;
  surfaces: Record<Part, Surface>;
  /** 1 draws light instead of matter. */
  hologram: number;
  /** For the swatch in the interface. */
  swatch: [string, string];
}

const LENS: RGB = [0.5, 0.84, 1];
const UNDER: Pick<Finish['colours'], 'rubber'> = { rubber: [0.011, 0.0115, 0.013] };
const GLOW: Pick<Finish['surfaces'], 'glow' | 'light' | 'rubber'> = {
  rubber: [0, 0.66, 0, 0],
  glow: [0, 0.2, 0, 0],
  light: [0, 0.3, 0, 0],
};

const SILVER: RGB = [0.6, 0.635, 0.68];

export const FINISHES: Record<FinishName, Finish> = {
  midnight: {
    label: 'Midnight',
    note: 'Deep blue lacquer and silver',
    colours: {
      paint: [0.012, 0.04, 0.135],
      trim: SILVER,
      steel: [0.105, 0.11, 0.12],
      glow: LENS,
      light: LENS,
      ...UNDER,
    },
    surfaces: { paint: [0.55, 0.3, 1, 0.45], trim: [1, 0.25, 0, 0.3], steel: [1, 0.4, 0, 0.6], ...GLOW },
    hologram: 0,
    swatch: ['#1d3f86', '#c9d2dc'],
  },
  crimson: {
    label: 'Crimson',
    note: 'Red lacquer over steel, brushed gold',
    colours: {
      paint: [0.38, 0.0055, 0.0085],
      trim: [0.88, 0.545, 0.27],
      steel: [0.105, 0.11, 0.12],
      glow: LENS,
      light: LENS,
      ...UNDER,
    },
    bodyTrim: SILVER,
    surfaces: { paint: [0.5, 0.33, 1, 0.5], trim: [1, 0.27, 0, 0.35], steel: [1, 0.4, 0, 0.6], ...GLOW },
    hologram: 0,
    swatch: ['#a81420', '#d9ab6a'],
  },
  steel: {
    label: 'Steel',
    note: 'The prototype: bare, polished metal',
    colours: {
      paint: [0.56, 0.575, 0.6],
      trim: [0.3, 0.305, 0.32],
      steel: [0.1, 0.104, 0.112],
      glow: LENS,
      light: LENS,
      ...UNDER,
    },
    surfaces: { paint: [1, 0.24, 0, 0], trim: [1, 0.34, 0, 0.2], steel: [1, 0.42, 0, 0.5], ...GLOW },
    hologram: 0,
    swatch: ['#c3c8cf', '#70767e'],
  },
  stealth: {
    label: 'Stealth',
    note: 'Matt graphite and dark copper',
    colours: {
      paint: [0.021, 0.023, 0.027],
      trim: [0.36, 0.165, 0.075],
      steel: [0.03, 0.032, 0.036],
      glow: LENS,
      light: LENS,
      ...UNDER,
    },
    surfaces: { paint: [0.55, 0.46, 0.28, 0.85], trim: [1, 0.33, 0, 0.3], steel: [1, 0.46, 0, 0.6], ...GLOW },
    hologram: 0,
    swatch: ['#4b505a', '#b87f57'],
  },
  hologram: {
    label: 'Hologram',
    note: 'Projected light, nothing solid',
    colours: {
      paint: [0.2, 0.62, 1],
      trim: [0.62, 0.9, 1],
      steel: [0.08, 0.3, 0.55],
      glow: [0.8, 0.95, 1],
      light: [0.8, 0.95, 1],
      rubber: [0.03, 0.12, 0.24],
    },
    surfaces: { paint: [0, 0.5, 0, 0], trim: [0, 0.5, 0, 0], steel: [0, 0.5, 0, 0], ...GLOW },
    hologram: 1,
    swatch: ['#58bdf5', '#c5ecff'],
  },
};
export const FINISH_NAMES = Object.keys(FINISHES) as FinishName[];
