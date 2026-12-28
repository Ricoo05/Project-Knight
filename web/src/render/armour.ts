// The armour itself: one draw call per material for each hand, and for the body. The graphics card moves every
// plate, both with the bones and while the suit assembles or changes its finish.

import {
  type BufferGeometry,
  ClampToEdgeWrapping,
  Color,
  DataTexture,
  FloatType,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshDepthMaterial,
  MeshPhysicalMaterial,
  NearestFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  RGBADepthPacking,
  RGBAFormat,
  Texture,
  Vector2,
  Vector3,
  Vector4,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { BODY_SEGMENTS, type BodyRig } from './body-rig.ts';
import { FINISHES, type FinishName, PARTS, type Part } from './finishes.ts';
import { type HandRig, SEGMENTS } from './rig.ts';

/** One tile of surface grain in millimetres. */
const TILE = 34;

/** What differs between the gauntlets and the suit for the body. */
export interface Kind {
  name: 'gauntlet' | 'suit';
  model: string;
  segments: number;
  /** Side of the texture in millimetres. */
  sheet: number;
}
const GAUNTLET: Kind = { name: 'gauntlet', model: 'knight.glb', segments: SEGMENTS, sheet: 673 };
const SUIT: Kind = { name: 'suit', model: 'suit.glb', segments: BODY_SEGMENTS, sheet: 2651 };

export interface ArmourAsset {
  kind: Kind;
  geometry: Record<Part, BufferGeometry>;
  parts: DataTexture;
  shade: Texture;
  etch: Texture;
  etchMirrored: Texture;
}

export interface Wardrobe {
  gauntlet: ArmourAsset;
  suit: ArmourAsset;
  grain: Texture;
  scratches: Texture;
}

async function picture(url: string, grey: boolean, repeat = false) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} is missing (${response.status})`);
  const bitmap = await createImageBitmap(await response.blob(), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const t = new Texture(bitmap as unknown as HTMLImageElement);
  t.format = grey ? RedFormat : RGBAFormat;
  t.colorSpace = NoColorSpace;
  t.flipY = false;
  t.wrapS = t.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export async function loadArmour(base: string): Promise<Wardrobe> {
  const at = (file: string) => `${base}static/gauntlet/${file}`;
  const [gauntlet, suit, grain, scratches] = await Promise.all([
    loadKind(base, GAUNTLET),
    loadKind(base, SUIT),
    picture(at('grain.png'), false, true),
    picture(at('scratches.png'), true, true),
  ]);
  return { gauntlet, suit, grain, scratches };
}

async function loadKind(base: string, kind: Kind): Promise<ArmourAsset> {
  const at = (file: string) => `${base}static/${kind.name}/${file}`;
  const [model, shade, etch, mirrored] = await Promise.all([
    new GLTFLoader().loadAsync(at(kind.model)),
    picture(at('shade.webp'), true),
    picture(at('etch.png'), true),
    kind === GAUNTLET ? picture(at('etch-mirrored.png'), true) : null,
  ]);
  const geometry = {} as Record<Part, BufferGeometry>;
  model.scene.traverse((o) => {
    if (o instanceof Mesh) geometry[o.name as Part] = o.geometry;
  });
  const extras = model.parser.json.extras as { parts: number[] };
  const table = Float32Array.from(extras.parts);
  const parts = new DataTexture(table, table.length / 4, 1, RGBAFormat, FloatType);
  parts.minFilter = parts.magFilter = NearestFilter;
  parts.needsUpdate = true;
  return { kind, geometry, parts, shade, etch, etchMirrored: mirrored ?? etch };
}

const vertexHead = ({ segments }: Kind) => /* glsl */ `
attribute vec4 _part;
uniform mat4 uSegments[${segments}];
uniform sampler2D uParts;
uniform float uAssembly;
uniform float uSweep;
uniform float uFront;
flat varying vec4 vPart;   // order, random, heat of a landing plate, bone
varying float vWear;
varying vec3 vLocal;
mat4 gSegment;
vec3 gLocal;
mat3 gTurn;

mat3 turnAbout(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1. - c;
  return mat3(c + a.x * a.x * k, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s,
              a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.y * a.z * k + a.x * s,
              a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k);
}
vec3 hash3(float n) { return fract(sin(vec3(n, n + 17.3, n + 41.7) * vec3(12.9898, 78.233, 37.719)) * 43758.5453); }

/** Where a plate is: on the hand, or on its way there. */
void setPlate(vec3 p) {
  int id = int(_part.y + .5) + 256 * int(_part.z + .5);
  vec4 part = texelFetch(uParts, ivec2(id, 0), 0);
  vec3 dice = hash3(float(id));
  gSegment = uSegments[int(_part.x + .5)];
  #ifdef BODY
    // Bigger plates come from further away, but never through the camera.
    float k = clamp((uAssembly * 1.2 - part.w - dice.x * .05) / .15, 0., 1.);
    vec3 outward = normalize(vec3(part.x, part.y * .4, part.z * .5) + vec3(1e-4, 0., 1e-4));
    float reach = .16 + dice.z * .22;
  #else
    float k = clamp((uAssembly * 1.45 - part.w - dice.x * .1) / .35, 0., 1.);
    vec3 outward = normalize(vec3(part.x, 0., part.z) + vec3(1e-4, 0., 1e-4));
    float reach = .10 + dice.z * .12;
  #endif
  float away = pow(1. - k, 2.4);
  gTurn = turnAbout(normalize(dice - .5), away * 3.4 * (dice.y - .2));
  float lifted = sin(clamp((uSweep * 1.35 - part.w) / .2, 0., 1.) * 3.1416) * .0035;
  gLocal = part.xyz + gTurn * (p - part.xyz) * smoothstep(0., .3, k)
         + outward * (away * reach + lifted) + vec3(0., away * (dice.x - .75) * .16, 0.);
  if (k <= 0.) gLocal = vec3(0.);
  vPart = vec4(part.w, dice.y, k >= 1. ? 0. : smoothstep(.45, .98, k), _part.x);
  vWear = _part.w / 255.;
  vLocal = p;
}
`;

const FRAGMENT_HEAD = /* glsl */ `
flat varying vec4 vPart;
varying float vWear;
varying vec3 vLocal;
uniform sampler2D uEtch, uGrain, uScratches;
uniform vec3 uColourA, uColourB, uLight, uRoom[4];
uniform vec4 uSurfaceA, uSurfaceB;
uniform vec2 uHologram;
uniform float uSweep, uPower, uEyes, uTime, uRoomMix, uAssembly;
vec4 gSurface;
float gGroove, gMark, gWorn, gHologram, gFront;
vec3 gBase;

vec3 roomLight(vec3 d) {
  vec3 q = d * .5 + .5;
  return mix(vec3(1.), .5 * (mix(uRoom[0], uRoom[1], q.x) + mix(uRoom[3], uRoom[2], q.y)), uRoomMix);
}
`;

const surface = ({ sheet }: Kind) => /* glsl */ `
  vec2 sheet = vAoMapUv;
  vec2 fine = sheet * ${(sheet / TILE).toFixed(3)};
  vec3 grain = texture2D(uGrain, fine).rgb;
  float cloud = texture2D(uGrain, fine * .21 + vPart.y).b;
  float scratch = texture2D(uScratches, fine * .37 + vPart.yx).r;
  float etched = texture2D(uEtch, sheet).r;
  gGroove = smoothstep(.47, .1, etched);
  gMark = smoothstep(.56, .9, etched);
  float turned = clamp((uSweep * 1.35 - vPart.x) / .2, 0., 1.);
  float taken = smoothstep(.35, .65, turned);
  gFront = sin(turned * 3.1416);
  gBase = mix(uColourA, uColourB, taken);
  gSurface = mix(uSurfaceA, uSurfaceB, taken);
  gHologram = mix(uHologram.x, uHologram.y, taken);
  gWorn = smoothstep(.5, 1., vWear * (.35 + cloud * 1.15)) * gSurface.w + scratch * vWear * gSurface.w * .5;
  gWorn = clamp(gWorn, 0., 1.);
  diffuseColor.rgb = gBase * (.93 + .14 * vPart.y) * (1. - .07 * (cloud - .5));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .45, .44), gWorn);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.62), gBase * .25, step(.25, dot(gBase, vec3(.33)))), gMark * .85);
  diffuseColor.rgb *= 1. - .82 * gGroove;
`;

const BUMP = /* glsl */ `
  {
    vec2 slope = (grain.rg - .502) * (.03 + .3 * gSurface.y * gSurface.y) * (1. - .5 * gSurface.z);
    vec2 e = vec2(1. / 4096., 0.);
    slope += vec2(texture2D(uEtch, sheet - e.xy).r - texture2D(uEtch, sheet + e.xy).r,
                  texture2D(uEtch, sheet - e.yx).r - texture2D(uEtch, sheet + e.yx).r) * -1.5 * (1. - gMark);
    vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
    vec2 ux = dFdx(sheet), uy = dFdy(sheet);
    vec3 px = cross(dy, normal), py = cross(normal, dx);
    vec3 tangent = px * ux.x + py * uy.x, bitangent = px * ux.y + py * uy.y;
    float size = max(dot(tangent, tangent), dot(bitangent, bitangent));
    if (size > 0.) normal = normalize(normal - (tangent * slope.x + bitangent * slope.y) * inversesqrt(size));
  }
`;

const LAMPS = /* glsl */ `
  {
    #ifdef KITE
      // Knight's mark on the chest: a kite, cut like a stone.
      vec2 q = (vLocal.xy - vec2(0., -.084)) * 1000.;
      float d = abs(q.x) / 28. + (q.y > 0. ? q.y / 33.4 : -q.y / 52.4);
      float core = smoothstep(.62, 0., d);
      float edge = exp(-pow((d - .8) / .07, 2.));
      float cut = exp(-pow(min(abs(q.x), abs(q.y)) / .55, 2.)) * step(d, .74);
      float beat = .94 + .06 * sin(uTime * 1.7);
      totalEmissiveRadiance += gBase * (.1 + uPower * beat * (1.1 + core * 7.5 + edge * 6.) * (1. - .55 * cut));
    #endif
    #ifdef LENS
      vec2 q = (vLocal.xy - vec2(.0015, .047)) * 1000.;
      float r = length(q), a = atan(q.y, q.x);
      float core = smoothstep(4.6, 1.2, r);
      float ring = exp(-pow((r - 7.3) / .85, 2.));
      float rim = exp(-pow((r - 10.4) / .5, 2.));
      float vanes = .5 + .5 * smoothstep(-.1, .5, cos(a * 8. + uTime * .9));
      float charge = uPower;
      totalEmissiveRadiance += gBase * (.12 + core * (.7 + charge * 17.) + ring * vanes * (.8 + charge * 9.) + rim * (.3 + charge * 3.) + charge * charge * 1.1);
    #endif
    #ifdef STRIP
      #ifdef BODY
        // The band of the visor wakes up last.
        float lit = abs(vPart.w - 1.) < .5 ? uEyes * 1.5 : uPower;
        totalEmissiveRadiance += gBase * (.05 + lit * (4.6 + .3 * sin(uTime * 2.1)));
      #else
        totalEmissiveRadiance += gBase * (2.6 + uPower * 3.5 + .3 * sin(uTime * 2.1));
      #endif
    #endif
    totalEmissiveRadiance += uLight * (vPart.z * (.05 + 2.6 * vWear + 1.8 * gGroove) + gFront * (.05 + 2.4 * vWear + 1.5 * gGroove));
  }
`;

const FINAL = /* glsl */ `
  if (gHologram > 0.) {
    float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    float rim = pow(1. - facing, 1.8);
    float scan = .82 + .18 * sin(gl_FragCoord.y * 1.6 - uTime * 5.);
    float beat = .93 + .07 * sin(uTime * 23. + vPart.y * 40.);
    vec3 light = gBase * (.05 + rim * 1.15 + vWear * .85 + gGroove * 1.1 + gMark * .8) * scan * beat + totalEmissiveRadiance * .5;
    gl_FragColor = mix(gl_FragColor, vec4(light, .16 + .5 * rim), gHologram);
  }
`;

type Uniforms = Record<string, { value: unknown }>;

/** What all armour shares: textures, light and the finish. */
export class ArmourLook {
  readonly shared: Uniforms;
  readonly parts: Record<Part, Uniforms>;
  /** Trim of the body armour. */
  readonly bodyTrim: Uniforms;
  current: FinishName;
  /** Progress of a change of finish, 0 to 1. */
  private sweep = 1;
  private next: FinishName | null = null;

  constructor(asset: Pick<Wardrobe, 'grain' | 'scratches'>, finish: FinishName) {
    this.current = finish;
    this.shared = {
      uGrain: { value: asset.grain },
      uScratches: { value: asset.scratches },
      uTime: { value: 0 },
      uSweep: { value: 1 },
      uHologram: { value: new Vector2() },
      uLight: { value: new Color(0.45, 0.82, 1) },
      uRoom: { value: Array.from({ length: 4 }, () => new Vector3(1, 1, 1)) },
      uRoomMix: { value: 0 },
    };
    const blank = (): Uniforms => ({
      uColourA: { value: new Color() },
      uColourB: { value: new Color() },
      uSurfaceA: { value: new Vector4() },
      uSurfaceB: { value: new Vector4() },
    });
    this.parts = {
      paint: blank(),
      trim: blank(),
      steel: blank(),
      rubber: blank(),
      glow: blank(),
      light: blank(),
    };
    this.bodyTrim = blank();
    this.write('A', finish);
    this.write('B', finish);
  }

  /** Starts a wave that turns every plate from the elbow to the fingertips. */
  change(finish: FinishName) {
    if (this.sweep < 1) {
      this.next = finish;
      return;
    }
    if (finish === this.current) return;
    this.write('A', this.current);
    this.write('B', finish);
    this.current = finish;
    this.sweep = 0;
  }

  get changing() {
    return this.sweep < 1;
  }

  update(time: number, dt: number) {
    this.shared.uTime!.value = (time / 1000) % 1000;
    if (this.sweep < 1) this.sweep = Math.min(1, this.sweep + dt / 900);
    else if (this.next) {
      const next = this.next;
      this.next = null;
      this.change(next);
    }
    this.shared.uSweep!.value = this.sweep;
  }

  /** Light of the real room: linear colours from the left, right, top and bottom of the picture. */
  room(sides: [number, number, number][], strength: number) {
    const target = this.shared.uRoom!.value as Vector3[];
    const mean = sides.reduce((s, c) => s + c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, 0) / 4 + 0.03;
    sides.forEach((c, i) => {
      // Colours and direction count, the overall exposure of the webcam only a little.
      const k = (0.55 + Math.min(1, mean * 2.4) * 0.6) / mean;
      target[i]!.lerp(new Vector3(c[0] * k, c[1] * k, c[2] * k).clampScalar(0.12, 2.6), 0.25);
    });
    this.shared.uRoomMix!.value = strength;
  }

  private write(slot: 'A' | 'B', name: FinishName) {
    const f = FINISHES[name];
    for (const p of PARTS) {
      (this.parts[p][`uColour${slot}`]!.value as Color).setRGB(...f.colours[p]);
      (this.parts[p][`uSurface${slot}`]!.value as Vector4).set(...f.surfaces[p]);
    }
    (this.bodyTrim[`uColour${slot}`]!.value as Color).setRGB(...(f.bodyTrim ?? f.colours.trim));
    (this.bodyTrim[`uSurface${slot}`]!.value as Vector4).set(...f.surfaces.trim);
    const h = this.shared.uHologram!.value as Vector2;
    if (slot === 'A') h.x = f.hologram;
    else h.y = f.hologram;
  }
}

export class Armour {
  readonly group = new Group();
  /** 0 nothing, 1 complete. */
  assembly = 1;
  /** Charge of the palm light, 0 to 1 and beyond while firing. */
  power = 0;
  /** Light of the visor, 0 to 1. */
  eyes = 0;
  /** Drawn in front of everything that is not. */
  front = false;
  private readonly own: Uniforms;
  private readonly asset: ArmourAsset;

  constructor(asset: ArmourAsset, look: ArmourLook) {
    this.asset = asset;
    const { kind } = asset;
    const body = kind === SUIT;
    this.own = {
      uParts: { value: asset.parts },
      uSegments: { value: new Float32Array(kind.segments * 16) },
      uEyes: { value: 0 },
      uAssembly: { value: 1 },
      uFront: { value: 0 },
      uPower: { value: 0 },
      uEtch: { value: asset.etch },
    };
    for (const part of PARTS) {
      const material = new MeshPhysicalMaterial({
        aoMap: asset.shade,
        clearcoat: part === 'paint' ? 1 : 0,
        clearcoatRoughness: 0.07,
      });
      material.defines = {
        ...material.defines,
        ...(body ? { BODY: '' } : {}),
        ...(part === 'glow' ? { [body ? 'KITE' : 'LENS']: '' } : part === 'light' ? { STRIP: '' } : {}),
      };
      const paint = body && part === 'trim' ? look.bodyTrim : look.parts[part];
      const uniforms = { ...look.shared, ...paint, ...this.own };
      material.onBeforeCompile = (shader) => patchSurface(shader, uniforms, kind);
      const program = part === 'glow' || part === 'light' ? part : 'plate';
      material.customProgramCacheKey = () => `${kind.name}-${program}`;
      const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
      depth.defines = { ...depth.defines, ...(body ? { BODY: '' } : {}) };
      depth.onBeforeCompile = (shader) => patchDepth(shader, uniforms, kind);
      depth.customProgramCacheKey = () => `${kind.name}-depth`;
      const mesh = new Mesh(asset.geometry[part], material);
      mesh.customDepthMaterial = depth;
      mesh.frustumCulled = false;
      mesh.castShadow = part !== 'glow' && part !== 'light';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    this.group.matrixAutoUpdate = false;
    this.group.visible = false;
  }

  place(rig: HandRig) {
    this.take(rig.segments);
    this.own.uEtch!.value = rig.chirality > 0 ? this.asset.etch : this.asset.etchMirrored;
    this.group.matrix.makeScale(rig.chirality, 1, 1);
    this.group.matrixWorldNeedsUpdate = true;
  }

  /** The body armour is built as the mirror shows it, so nothing is flipped. */
  placeBody(rig: BodyRig) {
    this.take(rig.segments);
  }

  private take(segments: Float32Array) {
    (this.own.uSegments!.value as Float32Array).set(segments);
    this.own.uAssembly!.value = this.assembly;
    this.own.uPower!.value = this.power;
    this.own.uEyes!.value = this.eyes;
    this.own.uFront!.value = this.front ? 1 : 0;
  }
}

function patchSurface(shader: WebGLProgramParametersWithUniforms, uniforms: Uniforms, kind: Kind) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${vertexHead(kind)}`)
    .replace(
      '#include <beginnormal_vertex>',
      'setPlate(position);\nvec3 objectNormal = mat3(gSegment) * (gTurn * normal);',
    )
    .replace('#include <begin_vertex>', 'vec3 transformed = (gSegment * vec4(gLocal, 1.)).xyz;')
    // A hand the camera sees has nothing in front of it: it gets the near half of the depth for itself.
    .replace(
      '#include <project_vertex>',
      '#include <project_vertex>\ngl_Position.z = mix(gl_Position.z, .5 * (gl_Position.z - gl_Position.w), uFront);',
    );
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`)
    .replace('#include <color_fragment>', surface(kind))
    .replace(
      '#include <roughnessmap_fragment>',
      `float roughnessFactor = gSurface.y + (grain.b - .5) * .07 + (cloud - .5) * .06 + scratch * .1;
       roughnessFactor = clamp(mix(mix(roughnessFactor, .36, gWorn), .75, max(gGroove, gMark * .8)), .06, 1.);`,
    )
    .replace(
      '#include <metalnessmap_fragment>',
      'float metalnessFactor = mix(gSurface.x, 1., gWorn) * (1. - gMark) * (1. - .5 * gGroove);',
    )
    .replace('#include <normal_fragment_maps>', BUMP)
    .replace(
      '#include <clearcoat_normal_fragment_maps>',
      '#ifdef USE_CLEARCOAT\n clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, .18 + .7 * gGroove));\n#endif',
    )
    .replace('#include <emissivemap_fragment>', LAMPS)
    .replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>
       #ifdef USE_CLEARCOAT
         material.clearcoat *= gSurface.z * (1. - gWorn) * (1. - .8 * gGroove);
         material.clearcoatRoughness = max(material.clearcoatRoughness, .05 + scratch * .1 + (cloud - .5) * .05);
       #endif`,
    )
    .replace(
      '#include <lights_fragment_maps>',
      `#include <lights_fragment_maps>
       {
         vec3 mirror = reflect(-geometryViewDir, geometryNormal);
         irradiance *= roomLight(geometryNormal);
         radiance *= roomLight(mirror);
         #ifdef USE_CLEARCOAT
           clearcoatRadiance *= roomLight(mirror);
         #endif
       }`,
    )
    .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n${FINAL}`);
}

function patchDepth(shader: WebGLProgramParametersWithUniforms, uniforms: Uniforms, kind: Kind) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${vertexHead(kind)}`)
    .replace(
      '#include <begin_vertex>',
      'setPlate(position);\nvec3 transformed = (gSegment * vec4(gLocal, 1.)).xyz;',
    );
}
