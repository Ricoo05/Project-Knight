// Letters for the graphics card. Every letter is stored as the distance to its outline, so it stays sharp at any
// size and can glow.

import { DataTexture, LinearFilter, RedFormat, UnsignedByteType } from 'three';

/** `wide` for names and large figures, `thin` for the clock, `text` for everything small. */
export type Face = 'wide' | 'thin' | 'text';

export interface Glyph {
  /** Place in the texture, 0 to 1. */
  u: number;
  v: number;
  us: number;
  vs: number;
  /** Box around the letter relative to the pen, and the step to the next one, in units of the letter size. */
  x: number;
  y: number;
  w: number;
  h: number;
  advance: number;
}

const FONTS: Record<Face, string> = {
  wide: "600 expanded 44px 'Saira'",
  thin: "300 expanded 44px 'Saira'",
  text: "500 semi-expanded 44px 'Saira'",
};
export const FACES = Object.keys(FONTS) as Face[];
const EM = 44;
const PAD = 7;
const SIZE = 1024;
const LARGE = 1e20;
/** Every letter that is certain to be needed. Others are added when they first appear. */
const COMMON =
  ' 0123456789.,:%°+-−–·×/()!?’“”abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZéü¹²³⁴⁵⁶⁷⁸⁹⁰⁺⁻';

/** Where the edge of a letter lies in the stored range, and how many texture pixels the range spans. */
export const EDGE = 0.72;
export const SPAN = PAD / EDGE;

export class Type {
  readonly texture: DataTexture;
  private readonly glyphs = new Map<string, Glyph>();
  private readonly digit: Record<Face, number>;
  private readonly pen: CanvasRenderingContext2D;
  private readonly data = new Uint8Array(SIZE * SIZE);
  private x = 1;
  private y = 1;
  private row = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = c.height = EM * 2;
    this.pen = c.getContext('2d', { willReadFrequently: true })!;
    this.texture = new DataTexture(this.data, SIZE, SIZE, RedFormat, UnsignedByteType);
    this.texture.minFilter = this.texture.magFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    this.digit = { wide: 0, thin: 0, text: 0 };
  }

  /** Draws the common letters. The fonts have to be loaded before. */
  async load() {
    await Promise.all(FACES.map((f) => document.fonts.load(FONTS[f])));
    for (const face of FACES) {
      this.digit[face] = this.glyph(face, '0').advance;
      for (const c of COMMON) this.glyph(face, c);
    }
  }

  glyph(face: Face, char: string): Glyph {
    const key = face[0]! + char;
    let g = this.glyphs.get(key);
    if (!g) {
      g = this.make(face, char);
      this.glyphs.set(key, g);
      this.texture.needsUpdate = true;
    }
    return g;
  }

  /** Figures share one width, so numbers do not jump when they change. */
  step(face: Face, char: string, g: Glyph) {
    return char >= '0' && char <= '9' ? this.digit[face] : g.advance;
  }

  /** Width of a line of text in units of the letter size. */
  width(face: Face, text: string) {
    let w = 0;
    for (const c of text) w += this.step(face, c, this.glyph(face, c));
    return w;
  }

  private make(face: Face, char: string): Glyph {
    const { pen } = this;
    pen.font = FONTS[face];
    pen.textBaseline = 'alphabetic';
    const m = pen.measureText(char);
    const left = Math.floor(-m.actualBoundingBoxLeft);
    const top = Math.ceil(m.actualBoundingBoxAscent);
    const w = Math.max(0, Math.ceil(m.actualBoundingBoxRight) - left);
    const h = Math.max(0, top + Math.ceil(m.actualBoundingBoxDescent));
    const advance = m.width / EM;
    if (!w || !h) return { u: 0, v: 0, us: 0, vs: 0, x: 0, y: 0, w: 0, h: 0, advance };
    const cw = w + PAD * 2;
    const ch = h + PAD * 2;
    if (pen.canvas.width < cw || pen.canvas.height < ch) {
      pen.canvas.width = Math.max(pen.canvas.width, cw);
      pen.canvas.height = Math.max(pen.canvas.height, ch);
      pen.font = FONTS[face];
    }
    pen.clearRect(0, 0, cw, ch);
    pen.fillStyle = '#fff';
    pen.fillText(char, PAD - left, PAD + top);
    const field = distances(pen.getImageData(0, 0, cw, ch).data, cw, ch);
    if (this.x + cw + 1 > SIZE) {
      this.x = 1;
      this.y += this.row + 1;
      this.row = 0;
    }
    // A full sheet starts over. The common letters come back when they are used next.
    if (this.y + ch + 1 > SIZE) {
      this.glyphs.clear();
      this.data.fill(0);
      this.x = this.y = 1;
      this.row = 0;
    }
    for (let y = 0; y < ch; y++)
      this.data.set(field.subarray(y * cw, (y + 1) * cw), (this.y + y) * SIZE + this.x);
    const g: Glyph = {
      u: this.x / SIZE,
      v: this.y / SIZE,
      us: cw / SIZE,
      vs: ch / SIZE,
      x: (left - PAD) / EM,
      y: -(top + PAD) / EM,
      w: cw / EM,
      h: ch / EM,
      advance,
    };
    this.x += cw + 1;
    this.row = Math.max(this.row, ch);
    return g;
  }
}

/** Signed distance to the outline of a drawn letter, stored in bytes. Half covered pixels lie on the outline. */
function distances(pixels: Uint8ClampedArray, w: number, h: number) {
  const outer = new Float64Array(w * h).fill(LARGE);
  const inner = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = pixels[i * 4 + 3]! / 255;
    if (a === 0) continue;
    const d = 0.5 - a;
    outer[i] = a === 1 ? 0 : Math.max(0, d) ** 2;
    inner[i] = a === 1 ? LARGE : Math.max(0, -d) ** 2;
  }
  spread(outer, w, h);
  spread(inner, w, h);
  const out = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++)
    out[i] = Math.round(255 * clamp(EDGE - (Math.sqrt(outer[i]!) - Math.sqrt(inner[i]!)) / SPAN));
  return out;
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));

/** Squared distance to the nearest pixel of a shape: columns first, then rows (Felzenszwalb and Huttenlocher). */
function spread(grid: Float64Array, w: number, h: number) {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const v = new Uint16Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) line(grid, x, w, h, f, v, z);
  for (let y = 0; y < h; y++) line(grid, y * w, 1, w, f, v, z);
}

function line(
  grid: Float64Array,
  start: number,
  stride: number,
  n: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
) {
  v[0] = 0;
  z[0] = -LARGE;
  z[1] = LARGE;
  f[0] = grid[start]!;
  for (let q = 1, k = 0; q < n; q++) {
    f[q] = grid[start + q * stride]!;
    let s = 0;
    do {
      const r = v[k]!;
      s = (f[q]! - f[r]! + q * q - r * r) / (q - r) / 2;
    } while (s <= z[k]! && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = LARGE;
  }
  for (let q = 0, k = 0; q < n; q++) {
    while (z[k + 1]! < q) k++;
    const r = v[k]!;
    grid[start + q * stride] = f[r]! + (q - r) ** 2;
  }
}
