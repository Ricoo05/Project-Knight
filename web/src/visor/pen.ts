// Draws thousands of lines, arcs, panes of glass and letters in a handful of calls to the graphics card.
// Everything is given in pixels of the window, once per picture. What belongs to the visor is bent like its glass,
// and moves against the picture behind it when the head moves.

import {
  AddEquation,
  type BufferAttribute,
  CustomBlending,
  DynamicDrawUsage,
  Float32BufferAttribute,
  GLSL3,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RawShaderMaterial,
  Scene,
  Sphere,
  Vector2,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { BEND } from './bend.ts';
import { EDGE, type Face, Type } from './type.ts';

export type Colour = readonly [number, number, number];
export type Align = 'left' | 'center' | 'right';

export const WHITE: Colour = [0.93, 0.975, 1];
export const PALE: Colour = [0.6, 0.84, 1];
export const BLUE: Colour = [0.2, 0.62, 1];
export const GLASS: Colour = [0.012, 0.075, 0.17];
export const NIGHT: Colour = [0.008, 0.02, 0.04];
export const AMBER: Colour = [1, 0.72, 0.3];
export const RED: Colour = [1, 0.36, 0.3];

const TAU = Math.PI * 2;

const COMMON = /* glsl */ `
precision highp float;
uniform vec2 uSize;
uniform vec3 uBend;
uniform vec2 uShift;
vec4 place(vec2 p, float bent, float depth) {
  p += uShift * depth;
  vec2 c = uSize * .5, q = (p - c) / c;
  vec2 b = vec2(q.x * (1. + uBend.z * (1. - q.x * q.x)) * (1. - uBend.y * q.y * q.y), q.y * (1. - uBend.x * q.x * q.x));
  q = mix(q, b, bent);
  return vec4(q.x, -q.y, 0., 1.);
}
`;

const STROKE_VERTEX = /* glsl */ `
${COMMON}
in vec2 position;           // along the stroke 0 to 1, and which side of it
in vec4 aShape, aSpan, aColour, aStyle;
in vec2 aPlace;
out vec2 vAt;
flat out vec4 vColour, vStyle;
flat out vec3 vMeasure;     // half width, length, closed
void main() {
  float halo = 1.5 + aStyle.z * 11.;
  float pad = aSpan.z * .5 + halo;
  float across = position.y * pad, along, len;
  vec2 p;
  float closed = 0.;
  if (aSpan.w < .5) {
    vec2 d = aShape.zw - aShape.xy;
    len = length(d);
    d = len > 0. ? d / len : vec2(1., 0.);
    along = mix(-pad, len + pad, position.x);
    p = aShape.xy + d * along + vec2(-d.y, d.x) * across;
  } else {
    float sweep = aSpan.y - aSpan.x;
    float way = sweep < 0. ? -1. : 1.;
    len = abs(sweep) * aShape.z;
    closed = step(${(TAU - 0.001).toFixed(4)}, abs(sweep));
    float extra = (1. - closed) * pad / max(aShape.z, 1.) * way;
    float angle = mix(aSpan.x - extra, aSpan.y + extra, position.x);
    along = (angle - aSpan.x) * way * aShape.z;
    p = aShape.xy + vec2(cos(angle), sin(angle)) * max(0., aShape.z + across);
  }
  vAt = vec2(along, across);
  vColour = aColour;
  vStyle = aStyle;
  vMeasure = vec3(aSpan.z * .5, len, closed);
  gl_Position = place(p, aPlace.x, aPlace.y);
}
`;

const STROKE_FRAGMENT = /* glsl */ `
precision highp float;
uniform float uRatio;
in vec2 vAt;
flat in vec4 vColour, vStyle;
flat in vec3 vMeasure;
out vec4 result;
void main() {
  float d = abs(vAt.y) - vMeasure.x;
  if (vMeasure.z < .5) d = max(d, max(-vAt.x, vAt.x - vMeasure.y));
  if (vStyle.x > 0.) {
    float period = vMeasure.y / vStyle.x, fill = vStyle.y;
    float u = fract(vAt.x / period);
    float gap = u < fill ? -min(u, fill - u) : min(u - fill, 1. - u);
    d = max(d, gap * period);
  }
  float line = clamp(.5 - d * uRatio, 0., 1.);
  float t = clamp(vAt.x / max(vMeasure.y, 1e-3), 0., 1.);
  float strength = vColour.a * (vStyle.w > 0. ? 1. - vStyle.w * (1. - t) : 1. + vStyle.w * t);
  float far = max(d, 0.);
  float halo = vStyle.z * (.30 * exp(-far * .55) + .10 * exp(-far * .2) * max(0., 1. - far / 11.)) * (1. - line);
  result = vec4(vColour.rgb * strength * (line + halo), strength * line * .9);
}
`;

const FILL_VERTEX = /* glsl */ `
${COMMON}
in vec2 position;
in vec4 aTop, aBottom, aColour, aTint;
in vec2 aPlace;
out vec2 vUv;
out float vStrength;
flat out vec4 vColour;
void main() {
  vec2 a = mix(aTop.xy, aTop.zw, position.x), b = mix(aBottom.xy, aBottom.zw, position.x);
  vUv = position;
  vStrength = mix(mix(aTint.x, aTint.y, position.x), mix(aTint.z, aTint.w, position.x), position.y);
  vColour = aColour;
  gl_Position = place(mix(a, b, position.y), aPlace.x, aPlace.y);
}
`;

const FILL_FRAGMENT = /* glsl */ `
precision highp float;
in vec2 vUv;
in float vStrength;
flat in vec4 vColour;
out vec4 result;
void main() { result = vec4(vColour.rgb, 1.) * vColour.a * vStrength; }
`;

const GLYPH_VERTEX = /* glsl */ `
${COMMON}
in vec2 position;
in vec2 aOrigin;
in vec4 aAxes, aCell, aColour;
in vec3 aPlace;
out vec2 vUv;
flat out vec4 vColour;
flat out float vGlow;
void main() {
  vUv = aCell.xy + aCell.zw * position;
  vColour = aColour;
  vGlow = aPlace.z;
  gl_Position = place(aOrigin + aAxes.xy * position.x + aAxes.zw * position.y, aPlace.x, aPlace.y);
}
`;

const GLYPH_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uType;
in vec2 vUv;
flat in vec4 vColour;
flat in float vGlow;
out vec4 result;
void main() {
  // Four samples inside each pixel keep small letters clean.
  vec2 dx = dFdx(vUv) * .25, dy = dFdy(vUv) * .25;
  vec4 s = vec4(texture(uType, vUv - dx - dy).r, texture(uType, vUv + dx - dy).r,
                texture(uType, vUv - dx + dy).r, texture(uType, vUv + dx + dy).r);
  float middle = dot(s, vec4(.25));
  float soft = max(fwidth(middle) * .62, 1e-4);
  float line = dot(clamp((s - ${EDGE.toFixed(2)}) / soft + .5, 0., 1.), vec4(.25));
  float halo = vGlow * smoothstep(0., ${EDGE.toFixed(2)}, middle) * .34 * (1. - line);
  result = vec4(vColour.rgb * vColour.a * (line + halo * halo * 2.4), vColour.a * line * .95);
}
`;

/** One kind of shape. Every instance is a row of numbers, written anew for every picture. */
class Batch {
  readonly mesh: Mesh<InstancedBufferGeometry, RawShaderMaterial>;
  readonly data: Float32Array;
  readonly stride: number;
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly room: number;
  private n = 0;

  constructor(
    shape: { position: BufferAttribute; index: number[] },
    rows: [name: string, size: number][],
    room: number,
    material: RawShaderMaterial,
    order: number,
  ) {
    this.stride = rows.reduce((sum, [, size]) => sum + size, 0);
    this.room = room;
    this.data = new Float32Array(this.stride * room);
    this.buffer = new InstancedInterleavedBuffer(this.data, this.stride);
    this.buffer.setUsage(DynamicDrawUsage);
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', shape.position);
    g.setIndex(shape.index);
    let at = 0;
    for (const [name, size] of rows) {
      g.setAttribute(name, new InterleavedBufferAttribute(this.buffer, size, at));
      at += size;
    }
    g.instanceCount = 0;
    g.boundingSphere = new Sphere();
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  /** Where the next instance goes. When there is no room left, the last one is replaced. */
  next() {
    if (this.n < this.room) this.n++;
    return (this.n - 1) * this.stride;
  }

  flush() {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n) {
      this.buffer.clearUpdateRanges();
      this.buffer.addUpdateRange(0, this.n * this.stride);
      this.buffer.needsUpdate = true;
    }
    this.n = 0;
  }
}

function strip(steps: number) {
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    points.push(i / steps, -1, i / steps, 1);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  return { position: new Float32BufferAttribute(points, 2), index };
}

function sheet(steps: number) {
  const points: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    points.push(i / steps, 0, i / steps, 1);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
  }
  return { position: new Float32BufferAttribute(points, 2), index };
}

const FACE_ID: Record<Face, Face> = { wide: 'wide', thin: 'thin', text: 'text' };

export class Pen {
  readonly type = new Type();
  /** Settings for everything drawn next. */
  bent = 1;
  depth = 0;
  alpha = 1;
  glow = 0.6;
  /** 0 to 1: lines grow out of their first point while this rises. */
  drawn = 1;
  width = 1;
  height = 1;

  private readonly uniforms = {
    uSize: { value: new Vector2(1, 1) },
    uBend: { value: new Vector3(...BEND) },
    uShift: { value: new Vector2() },
    uRatio: { value: 1 },
    uType: { value: this.type.texture },
  };
  private readonly fine: Batch;
  private readonly long: Batch;
  private readonly round: Batch;
  private readonly glass: Batch;
  private readonly letters: Batch;
  private readonly scene = new Scene();
  private readonly eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    const material = (vertexShader: string, fragmentShader: string) =>
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: this.uniforms,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        side: 2,
      });
    const stroke = material(STROKE_VERTEX, STROKE_FRAGMENT);
    const rows: [string, number][] = [
      ['aShape', 4],
      ['aSpan', 4],
      ['aColour', 4],
      ['aStyle', 4],
      ['aPlace', 2],
    ];
    this.glass = new Batch(
      sheet(20),
      [
        ['aTop', 4],
        ['aBottom', 4],
        ['aColour', 4],
        ['aTint', 4],
        ['aPlace', 2],
      ],
      500,
      material(FILL_VERTEX, FILL_FRAGMENT),
      0,
    );
    this.fine = new Batch(strip(1), rows, 7000, stroke, 1);
    this.long = new Batch(strip(16), rows, 1600, stroke, 2);
    this.round = new Batch(strip(72), rows, 500, stroke, 3);
    this.letters = new Batch(
      sheet(1),
      [
        ['aOrigin', 2],
        ['aAxes', 4],
        ['aCell', 4],
        ['aColour', 4],
        ['aPlace', 3],
      ],
      4000,
      material(GLYPH_VERTEX, GLYPH_FRAGMENT),
      4,
    );
    for (const b of [this.glass, this.fine, this.long, this.round, this.letters]) this.scene.add(b.mesh);
  }

  resize(width: number, height: number, ratio: number) {
    this.width = width;
    this.height = height;
    this.uniforms.uSize.value.set(width, height);
    this.uniforms.uRatio.value = ratio;
  }

  /** How far things at depth 1 stand away from their place, in pixels. */
  shift(x: number, y: number) {
    this.uniforms.uShift.value.set(x, y);
  }

  /** Compiles the shaders, so the first picture is not late. */
  async warm(renderer: WebGLRenderer) {
    const all = [this.glass, this.fine, this.long, this.round, this.letters];
    for (const b of all) b.mesh.visible = true;
    await renderer.compileAsync(this.scene, this.eye);
    renderer.initTexture(this.type.texture);
  }

  render(renderer: WebGLRenderer) {
    for (const b of [this.glass, this.fine, this.long, this.round, this.letters]) b.flush();
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.eye);
    renderer.autoClear = clear;
  }

  // -- shapes ------------------------------------------------------------------------------------------------------

  line(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    width: number,
    colour: Colour,
    alpha: number,
    dashes = 0,
    fill = 0.5,
    fade = 0,
  ) {
    const a = alpha * this.alpha;
    if (a < 0.004) return;
    if (this.drawn < 1) {
      x1 = x0 + (x1 - x0) * this.drawn;
      y1 = y0 + (y1 - y0) * this.drawn;
    }
    const b = this.bent && Math.abs(x1 - x0) + Math.abs(y1 - y0) > 50 ? this.long : this.fine;
    const at = b.next();
    const { data } = b;
    data[at] = x0;
    data[at + 1] = y0;
    data[at + 2] = x1;
    data[at + 3] = y1;
    data[at + 4] = data[at + 5] = data[at + 7] = 0;
    data[at + 6] = width;
    this.finish(data, at + 8, colour, a, dashes, fill, fade);
  }

  /** Angles in radians, clockwise from the right. */
  arc(
    x: number,
    y: number,
    r: number,
    from: number,
    to: number,
    width: number,
    colour: Colour,
    alpha: number,
    dashes = 0,
    fill = 0.5,
    fade = 0,
  ) {
    const a = alpha * this.alpha;
    if (a < 0.004 || r <= 0) return;
    if (this.drawn < 1) to = from + (to - from) * this.drawn;
    // Turning things count on for ever. The graphics card only has seven digits.
    const turns = Math.floor(from / TAU) * TAU;
    from -= turns;
    to -= turns;
    const sweep = Math.abs(to - from);
    if (sweep < 1e-3) return;
    const b = sweep * Math.sqrt(r) > 7.5 ? this.round : this.long;
    const at = b.next();
    const { data } = b;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = r;
    data[at + 3] = 0;
    data[at + 4] = from;
    data[at + 5] = to;
    data[at + 6] = width;
    data[at + 7] = 1;
    this.finish(data, at + 8, colour, a, dashes, fill, fade);
  }

  circle(
    x: number,
    y: number,
    r: number,
    width: number,
    colour: Colour,
    alpha: number,
    dashes = 0,
    fill = 0.5,
    turn = 0,
  ) {
    this.arc(x, y, r, turn, turn + TAU, width, colour, alpha, dashes, fill);
  }

  dot(x: number, y: number, r: number, colour: Colour, alpha: number) {
    this.arc(x, y, r / 2, 0, TAU, r, colour, alpha);
  }

  /** A pane with four corners: top left, top right, bottom right, bottom left. Strengths in the same order. */
  pane(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    x3: number,
    y3: number,
    colour: Colour,
    alpha: number,
    s0 = 1,
    s1 = 1,
    s2 = 1,
    s3 = 1,
  ) {
    const a = alpha * this.alpha * this.drawn;
    if (a < 0.004) return;
    const at = this.glass.next();
    const { data } = this.glass;
    data[at] = x0;
    data[at + 1] = y0;
    data[at + 2] = x1;
    data[at + 3] = y1;
    data[at + 4] = x3;
    data[at + 5] = y3;
    data[at + 6] = x2;
    data[at + 7] = y2;
    data[at + 8] = colour[0];
    data[at + 9] = colour[1];
    data[at + 10] = colour[2];
    data[at + 11] = a;
    data[at + 12] = s0;
    data[at + 13] = s1;
    data[at + 14] = s3;
    data[at + 15] = s2;
    data[at + 16] = this.bent;
    data[at + 17] = this.depth;
  }

  /** `y` is the line the letters stand on. Returns the width. */
  text(
    s: string,
    x: number,
    y: number,
    size: number,
    colour: Colour,
    alpha: number,
    align: Align = 'left',
    face: Face = FACE_ID.text,
    turn = 0,
  ) {
    const { type, letters } = this;
    const width = align === 'left' && !turn ? 0 : type.width(face, s) * size;
    const a = alpha * this.alpha * this.drawn;
    if (a < 0.004) return width;
    const c = turn ? Math.cos(turn) : 1;
    const n = turn ? Math.sin(turn) : 0;
    let at = align === 'left' ? 0 : align === 'right' ? -width : -width / 2;
    const { data } = letters;
    for (const char of s) {
      const g = type.glyph(face, char);
      const step = type.step(face, char, g);
      if (g.w) {
        const o = letters.next();
        const gx = at + (g.x + (step - g.advance) / 2) * size;
        const gy = g.y * size;
        data[o] = x + gx * c - gy * n;
        data[o + 1] = y + gx * n + gy * c;
        data[o + 2] = g.w * size * c;
        data[o + 3] = g.w * size * n;
        data[o + 4] = -g.h * size * n;
        data[o + 5] = g.h * size * c;
        data[o + 6] = g.u;
        data[o + 7] = g.v;
        data[o + 8] = g.us;
        data[o + 9] = g.vs;
        data[o + 10] = colour[0];
        data[o + 11] = colour[1];
        data[o + 12] = colour[2];
        data[o + 13] = a;
        data[o + 14] = this.bent;
        data[o + 15] = this.depth;
        data[o + 16] = this.glow;
      }
      at += step * size;
    }
    return width || at;
  }

  measure(s: string, size: number, face: Face = 'text') {
    return this.type.width(face, s) * size;
  }

  private finish(
    data: Float32Array,
    at: number,
    colour: Colour,
    alpha: number,
    dashes: number,
    fill: number,
    fade: number,
  ) {
    data[at] = colour[0];
    data[at + 1] = colour[1];
    data[at + 2] = colour[2];
    data[at + 3] = alpha;
    data[at + 4] = dashes;
    data[at + 5] = fill;
    data[at + 6] = this.glow;
    data[at + 7] = fade;
    data[at + 8] = this.bent;
    data[at + 9] = this.depth;
  }
}
