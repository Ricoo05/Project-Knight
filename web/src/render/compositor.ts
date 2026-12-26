// Puts the picture together: the camera image, the armour in front of it, glow, and the light the armour casts.

import {
  BufferAttribute,
  BufferGeometry,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoColorSpace,
  OrthographicCamera,
  RawShaderMaterial,
  RGBAFormat,
  Scene,
  type Texture,
  Vector2,
  Vector3,
  Vector4,
  VideoFrameTexture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/** Points per hand that hold the camera image to the armour: wrist, knuckles, fingertips and forearm. */
export const GRIPS = 9;
const LEVELS = 5;

const VERTEX = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() { vUv = position.xy * .5 + .5; gl_Position = vec4(position.xy, 0., 1.); }
`;

const BRIGHT = /* glsl */ `
precision highp float;
uniform sampler2D tInput;
in vec2 vUv;
out vec4 result;
void main() {
  vec4 c = texture(tInput, vUv);
  c = min(c, vec4(24.));
  float l = max(c.r, max(c.g, c.b));
  float k = max(0., l - 1.9);
  result = vec4(c.rgb * (k * k / (k + 1.2)) / max(l, 1e-3), c.a);
}
`;

const DOWN = /* glsl */ `
precision highp float;
uniform sampler2D tInput;
uniform vec2 uTexel;
in vec2 vUv;
out vec4 result;
void main() {
  vec4 c = texture(tInput, vUv) * 4.;
  c += texture(tInput, vUv + uTexel * vec2(-1., -1.)) + texture(tInput, vUv + uTexel * vec2(1., -1.));
  c += texture(tInput, vUv + uTexel * vec2(-1., 1.)) + texture(tInput, vUv + uTexel * vec2(1., 1.));
  result = c / 8.;
}
`;

const UP = /* glsl */ `
precision highp float;
uniform sampler2D tInput, tSame;
uniform vec2 uTexel;
uniform float uSpread;
in vec2 vUv;
out vec4 result;
void main() {
  vec4 c = vec4(0.);
  c += texture(tInput, vUv + uTexel * vec2(-2., 0.)) + texture(tInput, vUv + uTexel * vec2(2., 0.));
  c += texture(tInput, vUv + uTexel * vec2(0., -2.)) + texture(tInput, vUv + uTexel * vec2(0., 2.));
  c += 2. * (texture(tInput, vUv + uTexel * vec2(-1., -1.)) + texture(tInput, vUv + uTexel * vec2(1., -1.))
           + texture(tInput, vUv + uTexel * vec2(-1., 1.)) + texture(tInput, vUv + uTexel * vec2(1., 1.)));
  c /= 12.;
  vec4 same = texture(tSame, vUv);
  result = mix(same, c, uSpread);
}
`;

const FINAL = /* glsl */ `
precision highp float;
uniform sampler2D tVideo, tScene, tBloom, tSoft;
uniform vec2 uSize;        // window in pixels
uniform vec4 uCover;       // window to video coordinates: scale, offset
uniform vec2 uVideoTexel;
uniform float uCamera;     // how much of the camera image shows
uniform float uAnalysis;   // plain grey picture for the vision view
uniform float uTime;
uniform vec4 uGrip[${GRIPS * 2}];   // where a point of a hand is shown, and how far it moved since the camera frame
uniform float uReach[${GRIPS * 2}];
uniform vec4 uShock[2];    // centre, age in seconds, strength
uniform vec4 uLamp[2];     // centre, radius, brightness
uniform vec3 uLampColour;
uniform float uFlash;
uniform vec2 uShift;       // parallax of the backdrop
uniform vec4 uSpot;        // the face: centre, size, strength
in vec2 vUv;
out vec4 result;

float dice(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }

/** Khronos PBR Neutral: keeps the colour of the paint while highlights run into white. */
vec3 neutral(vec3 c) {
  float x = min(c.r, min(c.g, c.b));
  float offset = x < .08 ? x - 6.25 * x * x : .04;
  c -= offset;
  float peak = max(c.r, max(c.g, c.b));
  const float start = .76;
  if (peak < start) return c;
  float d = 1. - start;
  float to = 1. - d * d / (peak + d - start);
  c *= to / peak;
  return mix(vec3(to), c, 1. / (.15 * (peak - to) + 1.));
}

vec3 camera(vec2 uv) {
  vec2 q = uv * uCover.xy + uCover.zw;
  q.x = 1. - q.x;           // the mirror
  q.y = 1. - q.y;
  vec3 c = texture(tVideo, q).rgb;
  // A 720p webcam on a full HD screen: bring back the edges that scaling softens.
  vec3 n = texture(tVideo, q + vec2(0., uVideoTexel.y)).rgb, s = texture(tVideo, q - vec2(0., uVideoTexel.y)).rgb;
  vec3 e = texture(tVideo, q + vec2(uVideoTexel.x, 0.)).rgb, w = texture(tVideo, q - vec2(uVideoTexel.x, 0.)).rgb;
  vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
  c = clamp(c + (4. * c - n - s - e - w) * .22, lo, hi);
  return toLinear(c);
}

void main() {
  float aspect = uSize.x / uSize.y;
  vec2 p = vec2(vUv.x * aspect, vUv.y);
  vec2 uv = vUv;

  // Between two camera frames, move the hand in the picture along with the armour.
  vec2 pull = vec2(0.);
  float sum = 0.;
  for (int i = 0; i < ${GRIPS * 2}; i++) {
    if (uReach[i] <= 0.) continue;
    vec2 d = p - vec2(uGrip[i].x * aspect, uGrip[i].y);
    float w = exp(-dot(d, d) / (uReach[i] * uReach[i]));
    pull += uGrip[i].zw * w;
    sum += w;
  }
  if (sum > 1e-4) uv -= pull / sum * (1. - exp(-1.6 * sum));

  float ringLight = 0.;
  for (int i = 0; i < 2; i++) {
    if (uShock[i].w <= 0.) continue;
    vec2 d = p - vec2(uShock[i].x * aspect, uShock[i].y);
    float r = length(d), front = uShock[i].z * 2.3;
    float band = exp(-pow((r - front) / (.03 + front * .09), 2.));
    float fade = uShock[i].w * exp(-uShock[i].z * 3.4);
    vec2 push = d / max(r, 1e-3) * band * fade * .05;
    uv -= vec2(push.x / aspect, push.y);
    ringLight += band * fade;
  }

  vec4 scene = texture(tScene, vUv);
  vec4 soft = texture(tSoft, vUv + vec2(0., .012));
  vec4 bloom = texture(tBloom, vUv);

  vec3 back;
  {
    // A dark studio with one soft pool of light.
    vec2 q = vec2((vUv.x - .5) * aspect, vUv.y - .5) - uShift;
    float pool = exp(-dot(q * vec2(.75, 1.15), q * vec2(.75, 1.15)) * 2.6);
    float ground = smoothstep(.02, -.62, q.y);
    back = vec3(.0021, .0024, .0030) + vec3(.0125, .0150, .0185) * pool * (1. - .45 * ground) + vec3(.004, .005, .006) * ground * pool;
  }
  if (uCamera > 0.) {
    vec2 frame = uv * uCover.xy + uCover.zw;
    vec2 inside = smoothstep(vec2(0.), uVideoTexel, frame) * smoothstep(vec2(1.), 1. - uVideoTexel, frame);
    vec3 c = camera(uv) * inside.x * inside.y;
    float grey = dot(c, vec3(.2126, .7152, .0722));
    // Inside the helmet it is dark. Your face keeps its colour, the room sinks into blue.
    vec2 q = p - vec2(uSpot.x * aspect, uSpot.y);
    q.y *= .78;
    float near = exp(-dot(q, q) / (uSpot.z * uSpot.z)) * uSpot.w;
    for (int i = 0; i < 2; i++) {
      if (uLamp[i].w <= 0.) continue;
      vec2 d = p - vec2(uLamp[i].x * aspect, uLamp[i].y);
      near = max(near, .55 * exp(-dot(d, d) * 11.));
    }
    vec3 lit = mix(vec3(grey), c, .86) * vec3(.97, .99, 1.03);
    lit = lit * .78 / (1. + lit * .34);
    vec3 night = mix(vec3(grey), c, .22) * vec3(.34, .62, 1.05);
    night = night * .27 / (1. + night * .9);
    vec3 suit = mix(night, lit, near);
    vec3 plain = vec3(grey) * vec3(.33, .44, .56);
    c = mix(suit, plain, uAnalysis);
    q = vUv - .5;
    c *= 1. - smoothstep(.16, 1., dot(q, q) * 2.4) * .6 * (1. - uAnalysis);
    for (int i = 0; i < 2; i++) {
      if (uLamp[i].w <= 0.) continue;
      vec2 d = p - vec2(uLamp[i].x * aspect, uLamp[i].y);
      float f = uLamp[i].w / (1. + dot(d, d) / (uLamp[i].z * uLamp[i].z));
      c *= 1. + uLampColour * f * 2.2;
      c += uLampColour * f * f * .004;
    }
    c *= 1. - .62 * soft.a * (1. - scene.a);
    back = mix(back, c, uCamera);
  }

  vec3 c = back * (1. - clamp(scene.a, 0., 1.)) + scene.rgb;
  c += bloom.rgb * .55 + uLampColour * (ringLight * .22 + uFlash * .5);
  c = toScreen(neutral(c));
  c += (dice(gl_FragCoord.xy + fract(uTime) * 61.) - .5) * (1.6 + 5. * uCamera * (1. - uAnalysis)) / 255.;
  result = vec4(c, 1.);
}
`;

const target = (w: number, h: number, samples = 0, depth = false) => {
  const t = new WebGLRenderTarget(w, h, {
    type: HalfFloatType,
    format: RGBAFormat,
    samples,
    depthBuffer: depth,
    minFilter: LinearFilter,
    magFilter: LinearFilter,
  });
  t.texture.generateMipmaps = false;
  return t;
};

export class Compositor {
  readonly scene: WebGLRenderTarget;
  readonly video = new VideoFrameTexture();
  readonly final: RawShaderMaterial;
  private readonly down: WebGLRenderTarget[] = [];
  private readonly up: WebGLRenderTarget[] = [];
  private readonly bright: RawShaderMaterial;
  private readonly shrink: RawShaderMaterial;
  private readonly grow: RawShaderMaterial;
  private readonly quad: Mesh;
  private readonly stage = new Scene();
  private readonly eye = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor() {
    this.video.colorSpace = NoColorSpace;
    this.video.flipY = false;
    this.video.generateMipmaps = false;
    this.video.minFilter = this.video.magFilter = LinearFilter;
    this.scene = target(4, 4, 4, true);
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(target(4, 4));
      if (i < LEVELS - 1) this.up.push(target(4, 4));
    }
    const material = (fragmentShader: string, uniforms: Record<string, { value: unknown }>) =>
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: VERTEX,
        fragmentShader,
        uniforms,
        depthTest: false,
        depthWrite: false,
      });
    this.bright = material(BRIGHT, { tInput: { value: null } });
    this.shrink = material(DOWN, { tInput: { value: null }, uTexel: { value: new Vector2() } });
    this.grow = material(UP, {
      tInput: { value: null },
      tSame: { value: null },
      uTexel: { value: new Vector2() },
      uSpread: { value: 0.62 },
    });
    const list = <V>(n: number, make: () => V) => Array.from({ length: n }, make);
    this.final = material(FINAL, {
      tVideo: { value: this.video },
      tScene: { value: this.scene.texture },
      tBloom: { value: this.up[0]!.texture },
      tSoft: { value: this.down[3]!.texture },
      uSize: { value: new Vector2(1, 1) },
      uCover: { value: new Vector4(1, 1, 0, 0) },
      uVideoTexel: { value: new Vector2(1 / 1280, 1 / 720) },
      uCamera: { value: 0 },
      uAnalysis: { value: 0 },
      uTime: { value: 0 },
      uGrip: { value: list(GRIPS * 2, () => new Vector4()) },
      uReach: { value: new Float32Array(GRIPS * 2) },
      uShock: { value: list(2, () => new Vector4()) },
      uLamp: { value: list(2, () => new Vector4()) },
      uLampColour: { value: new Vector3(0.42, 0.8, 1) },
      uFlash: { value: 0 },
      uShift: { value: new Vector2() },
      uSpot: { value: new Vector4(0.5, 0.55, 0.4, 0) },
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new Mesh(g, this.bright);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  /** `width` and `height` in real pixels of the 3D picture. */
  resize(width: number, height: number) {
    this.scene.setSize(width, height);
    for (let i = 0; i < LEVELS; i++) {
      const w = Math.max(2, width >> (i + 1));
      const h = Math.max(2, height >> (i + 1));
      this.down[i]!.setSize(w, h);
      this.up[i]?.setSize(w, h);
    }
  }

  render(renderer: WebGLRenderer) {
    const { down, up, bright, shrink, grow } = this;
    bright.uniforms.tInput!.value = this.scene.texture;
    this.pass(renderer, bright, down[0]!);
    for (let i = 1; i < LEVELS; i++) {
      const from = down[i - 1]!;
      shrink.uniforms.tInput!.value = from.texture;
      (shrink.uniforms.uTexel!.value as Vector2).set(1 / from.width, 1 / from.height);
      this.pass(renderer, shrink, down[i]!);
    }
    for (let i = LEVELS - 2; i >= 0; i--) {
      const from = i === LEVELS - 2 ? down[LEVELS - 1]! : up[i + 1]!;
      grow.uniforms.tInput!.value = from.texture;
      grow.uniforms.tSame!.value = down[i]!.texture;
      (grow.uniforms.uTexel!.value as Vector2).set(1 / from.width, 1 / from.height);
      this.pass(renderer, grow, up[i]!);
    }
    this.pass(renderer, this.final, null);
  }

  private pass(renderer: WebGLRenderer, material: RawShaderMaterial, to: WebGLRenderTarget | null) {
    this.quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(this.stage, this.eye);
  }
}

export type Value<T> = { value: T };
export type { Texture };
