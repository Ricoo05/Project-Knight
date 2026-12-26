// The model that floats between your hands. Units are metres; every view fits into a ball of about 13 cm.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  Points,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';
import { clamp } from '../core/math.ts';
import {
  ATOM_COLOURS,
  bySymbol,
  dice,
  ELEMENTS,
  type Element,
  type Kind,
  molecule,
  orbital,
  pack,
  quarks,
  subshells,
} from './matter.ts';

export const SIZE = 0.13;
const ICE = new Color(0.2, 0.68, 1);
const WARM = new Color(1, 0.42, 0.08);
const PROTON = new Color(0.92, 0.3, 0.035);
const NEUTRON = new Color(0.2, 0.27, 0.32);
const TAU = Math.PI * 2;

/** Something in the model that can be opened. */
export interface Part {
  kind: Kind;
  index: number;
  label: string;
  /** For atoms in a molecule. */
  symbol?: string;
  at: Vector3;
  r: number;
}

export interface Place {
  z: number;
  kind: Kind;
  index: number;
}

const BALL = new SphereGeometry(1, 40, 28);
const DOT = new SphereGeometry(1, 14, 10);
const tmp = { m: new Matrix4(), v: new Vector3(), q: new Quaternion(), c: new Color() };

const additive = (
  vertexShader: string,
  fragmentShader: string,
  uniforms: Record<string, { value: unknown }>,
) =>
  new ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
  });

/** One view of the model: an atom, a nucleus, a cloud and so on. */
class Scene {
  readonly group = new Group();
  readonly parts: Part[] = [];
  readonly alpha = { value: 0 };
  readonly time = { value: 0 };
  /** Things to do in every picture. `open` grows from 0 to 1 when the model is pulled apart. */
  readonly moves: ((t: number, open: number) => void)[] = [];
  private readonly solids: MeshPhysicalMaterial[] = [];
  private readonly own: { dispose(): void }[] = [];

  keep<T extends { dispose(): void }>(x: T) {
    this.own.push(x);
    return x;
  }

  solid(options: ConstructorParameters<typeof MeshPhysicalMaterial>[0]) {
    const m = this.keep(new MeshPhysicalMaterial({ transparent: true, ...options }));
    this.solids.push(m);
    return m;
  }

  fade(alpha: number) {
    this.alpha.value = alpha;
    for (const m of this.solids) {
      m.opacity = alpha;
      m.depthWrite = alpha > 0.6;
    }
  }

  dispose() {
    for (const x of this.own) x.dispose();
    this.group.removeFromParent();
  }

  /** Polished balls that can be aimed at. */
  balls(
    at: V[],
    radii: number[],
    colours: Color[],
    parts: Part[],
    surface: ConstructorParameters<typeof MeshPhysicalMaterial>[0] = {},
  ) {
    const mesh = this.keep(
      new InstancedMesh(
        BALL,
        this.solid({ roughness: 0.3, metalness: 0.1, clearcoat: 0.7, clearcoatRoughness: 0.12, ...surface }),
        at.length,
      ),
    );
    at.forEach((p, i) => {
      mesh.setMatrixAt(i, tmp.m.makeScale(radii[i]!, radii[i]!, radii[i]!).setPosition(...p));
      mesh.setColorAt(i, colours[i]!);
    });
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.parts.push(...parts);
    this.lights.push({ mesh, parts, colours });
    return mesh;
  }

  private readonly lights: { mesh: InstancedMesh; parts: Part[]; colours: Color[] }[] = [];

  /** Makes the part under the pointer shine. */
  aim(part: Part | null) {
    for (const { mesh, parts, colours } of this.lights) {
      parts.forEach((p, i) => {
        tmp.c.copy(colours[i]!);
        if (p === part) tmp.c.lerp(new Color(1, 1, 1), 0.25).multiplyScalar(3.2);
        mesh.setColorAt(i, tmp.c);
      });
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** A shell of light, brightest at its edge. */
  shell(radius: number, colour: Color, strength: number) {
    const m = this.keep(
      additive(
        'varying vec3 vN, vV; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalMatrix * normal; vV = -p.xyz; gl_Position = projectionMatrix * p; }',
        `uniform vec3 uColour; uniform float uAlpha; varying vec3 vN, vV;
         void main() { float f = 1. - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uColour * (pow(f, 3.2) + .035) * uAlpha, 0.); }`,
        { uColour: { value: colour.clone().multiplyScalar(strength) }, uAlpha: this.alpha },
      ),
    );
    const mesh = new Mesh(BALL, m);
    mesh.scale.setScalar(radius);
    mesh.renderOrder = 5;
    this.group.add(mesh);
    return mesh;
  }

  /** A cloud of points. Those with a negative sign get the second colour. */
  cloud(at: Float32Array, sign: Float32Array, size: number, strength: number, plus = ICE, minus = WARM) {
    const g = this.keep(new BufferGeometry());
    g.setAttribute('position', new BufferAttribute(at, 3));
    g.setAttribute('sign', new BufferAttribute(sign, 1));
    const m = this.keep(
      additive(
        `attribute float sign; uniform float uSize, uAlpha; uniform vec3 uPlus, uMinus; varying vec3 vC;
         void main() {
           vec4 p = modelViewMatrix * vec4(position, 1.);
           gl_Position = projectionMatrix * p;
           float px = uSize * 540. * projectionMatrix[1][1] / -p.z;
           gl_PointSize = max(px, 1.6);
           vC = (sign > 0. ? uPlus : uMinus) * uAlpha * min(1., px * px / 2.56);
         }`,
        `varying vec3 vC; void main() { vec2 d = gl_PointCoord - .5; float f = max(0., 1. - dot(d, d) * 4.); gl_FragColor = vec4(vC * f * f, 0.); }`,
        {
          uSize: { value: size },
          uAlpha: this.alpha,
          uPlus: { value: plus.clone().multiplyScalar(strength) },
          uMinus: { value: minus.clone().multiplyScalar(strength) },
        },
      ),
    );
    const mesh = new Points(g, m);
    mesh.frustumCulled = false;
    this.group.add(mesh);
    return mesh;
  }
}

type V = [number, number, number];
const scaled = (p: V, k: number): V => [p[0] * k, p[1] * k, p[2] * k];

function nucleons(e: Element) {
  let p = 0;
  let n = 0;
  return Array.from({ length: e.mass }, (_, i) =>
    Math.floor(((i + 1) * e.z) / e.mass) > Math.floor((i * e.z) / e.mass)
      ? { kind: 'proton' as const, index: p++ }
      : { kind: 'neutron' as const, index: n++ },
  );
}

function atomScene(e: Element) {
  const s = new Scene();
  const core = new Group();
  s.group.add(core);
  const list = nucleons(e);
  const balls = pack(e.mass);
  const rim = Math.max(...balls.map((b) => Math.hypot(...b))) + 1;
  const size = 0.013 + 0.0125 * Math.cbrt(e.mass / 238);
  const k = size / rim;
  const mesh = s.balls(
    balls.map((b) => scaled(b, k)),
    balls.map(() => k),
    list.map((x) => (x.kind === 'proton' ? PROTON : NEUTRON)),
    [],
  );
  core.add(mesh);
  const nucleus: Part = { kind: 'nucleus', index: 0, label: 'Nucleus', at: new Vector3(), r: size * 1.15 };
  s.parts.push(nucleus);
  const glow = s.shell(size * 1.5, WARM, 1.3);

  const count = e.shells.length;
  const dots = s.keep(
    new InstancedMesh(DOT, s.keep(new MeshBasicMaterial({ color: new Color(1.5, 3.1, 4.2) })), e.z),
  );
  dots.frustumCulled = false;
  s.group.add(dots);
  let first = 0;
  const all = subshells(e);
  e.shells.forEach((electrons, i) => {
    const radius = count === 1 ? SIZE * 0.72 : SIZE * (0.36 + (0.64 * i) / (count - 1));
    const tilt = new Quaternion().setFromAxisAngle(
      tmp.v.set(Math.cos(i * 2.4), 0.25 * Math.sin(i * 1.7), Math.sin(i * 2.4)).normalize(),
      0.5 + 0.34 * Math.sin(i * 1.9 + 0.6) + Math.PI / 2,
    );
    const speed = (i % 2 ? -1 : 1) * (0.42 + 1.1 / (i + 1));
    const g = s.keep(new TorusGeometry(radius, 0.00034, 6, 320));
    const m = s.keep(
      additive(
        'varying float vA; void main() { vA = atan(position.y, position.x); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        `uniform vec3 uColour; uniform float uAlpha, uTurn, uCount, uWay, uAimed; varying float vA;
         void main() {
           float behind = fract((uTurn - vA) * uWay * uCount / ${TAU.toFixed(6)});
           float tail = pow(1. - behind, 5.) * 1.7;
           gl_FragColor = vec4(uColour * (.16 + uAimed * .7 + tail) * uAlpha, 0.);
         }`,
        {
          uColour: { value: ICE.clone().multiplyScalar(1.15) },
          uAlpha: s.alpha,
          uTurn: { value: 0 },
          uCount: { value: electrons },
          uWay: { value: Math.sign(speed) },
          uAimed: { value: 0 },
        },
      ),
    );
    const ring = new Mesh(g, m);
    ring.quaternion.copy(tilt);
    ring.renderOrder = 4;
    s.group.add(ring);
    const mine: Part[] = [];
    for (let j = 0; j < electrons; j++) {
      // Opening an electron shows the subshell it belongs to.
      let left = j;
      const sub = all.findIndex((o) => {
        if (o.n !== i + 1) return false;
        left -= o.count;
        return left < 0;
      });
      const part: Part = {
        kind: 'orbital',
        index: Math.max(0, sub),
        label: `Electron, shell ${i + 1}`,
        at: new Vector3(),
        r: 0.0052,
      };
      mine.push(part);
      s.parts.push(part);
    }
    const from = first;
    first += electrons;
    const small = electrons > 9 ? 0.0019 : 0.0026;
    s.moves.push((t) => {
      const turn = (t * speed + i * 1.3) % TAU;
      m.uniforms.uTurn!.value = turn;
      for (let j = 0; j < electrons; j++) {
        const a = turn + (j * TAU) / electrons;
        const p = mine[j]!.at.set(Math.cos(a) * radius, Math.sin(a) * radius, 0).applyQuaternion(tilt);
        dots.setMatrixAt(from + j, tmp.m.makeScale(small, small, small).setPosition(p));
      }
      dots.instanceMatrix.needsUpdate = true;
    });
  });
  s.moves.push((t) => {
    core.rotation.set(t * 0.13, t * 0.31, 0);
    const a = s.alpha.value;
    (dots.material as MeshBasicMaterial).color.setRGB(1.5 * a, 3.1 * a, 4.2 * a);
    glow.scale.setScalar(size * (1.5 + 0.05 * Math.sin(t * 2.1)));
  });
  s.shell(SIZE * 1.04, ICE, 0.5);
  return s;
}

function nucleusScene(e: Element) {
  const s = new Scene();
  const list = nucleons(e);
  const balls = pack(e.mass);
  const rim = Math.max(...balls.map((b) => Math.hypot(...b))) + 1;
  const k = Math.min(0.036, (SIZE * 0.86) / rim);
  const parts = list.map(
    (x, i): Part => ({
      ...x,
      label: `${x.kind === 'proton' ? 'Proton' : 'Neutron'} ${x.index + 1}`,
      at: new Vector3(...scaled(balls[i]!, k)),
      r: k,
    }),
  );
  const mesh = s.balls(
    balls.map((b) => scaled(b, k)),
    balls.map(() => k),
    list.map((x) => (x.kind === 'proton' ? PROTON : NEUTRON)),
    parts,
  );
  const seeds = balls.map((_, i) => dice(i + 5)() * TAU);
  s.moves.push((t, open) => {
    // Pulled apart, the balls leave gaps through which you can reach the ones inside.
    const gap = 1 + open * Math.min(1.2, (SIZE * 1.3) / (rim * k) - 1);
    const size = k * (1 - 0.3 * open);
    balls.forEach((b, i) => {
      const w = 1 + 0.012 * Math.sin(t * 5 + seeds[i]!);
      parts[i]!.at.set(b[0] * k * gap * w, b[1] * k * gap * w, b[2] * k * gap * w);
      parts[i]!.r = size;
      mesh.setMatrixAt(i, tmp.m.makeScale(size, size, size).setPosition(parts[i]!.at));
    });
    mesh.instanceMatrix.needsUpdate = true;
  });
  return s;
}

/** Points in the cloud of an orbital. */
const CLOUD = 52000;

function orbitalScene(e: Element, index: number) {
  const s = new Scene();
  const list = subshells(e);
  const sub = list[clamp(index, 0, list.length - 1)]!;
  const at = new Float32Array(CLOUD * 3);
  const sign = new Float32Array(CLOUD);
  const more = orbital(sub, SIZE, at, sign);
  const { geometry } = s.cloud(at, sign, 0.0011, 0.62);
  let ready = 0;
  const grow = () => {
    if (ready === CLOUD) return;
    const from = ready;
    ready = more(CLOUD / 8);
    for (const name of ['position', 'sign']) {
      const a = geometry.getAttribute(name) as BufferAttribute;
      a.addUpdateRange(from * a.itemSize, (ready - from) * a.itemSize);
      a.needsUpdate = true;
    }
    geometry.setDrawRange(0, ready);
  };
  grow();
  s.moves.push(grow);
  s.parts.push({ kind: 'electron', index: 0, label: 'Electron', at: new Vector3(), r: SIZE * 0.55 });
  return s;
}

function moleculeScene(e: Element) {
  const s = new Scene();
  const m = molecule(e.symbol) ?? molecule('O')!;
  const at = m.atoms.map((a) => new Vector3(...a.at));
  const centre = at.reduce((c, p) => c.add(p), new Vector3()).multiplyScalar(1 / at.length);
  for (const p of at) p.sub(centre);
  const big = m.atoms.length > 8;
  const k = (SIZE * 0.72) / Math.max(...at.map((p) => p.length()), 0.5);
  for (const p of at) p.multiplyScalar(k);
  const radius = (symbol: string) =>
    symbol === 'H' ? 0.021 : big ? (symbol === 'Fe' ? 0.03 : 0.018) : 0.032;
  s.balls(
    at.map((p) => p.toArray()),
    m.atoms.map((a) => radius(a.symbol)),
    m.atoms.map((a) => new Color(...ATOM_COLOURS[a.symbol]!)),
    m.atoms.map(
      (a, i): Part => ({
        kind: 'atom',
        index: i,
        symbol: a.symbol,
        label: bySymbol.get(a.symbol)!.name,
        at: at[i]!,
        r: radius(a.symbol),
      }),
    ),
    { roughness: 0.22, metalness: 0 },
  );
  const rods = s.solid({ color: new Color(0.4, 0.46, 0.5), roughness: 0.3, metalness: 0.9 });
  for (const [a, b] of m.bonds) {
    const d = at[b]!.clone().sub(at[a]!);
    const rod = new Mesh(s.keep(new CylinderGeometry(0.0052, 0.0052, d.length(), 20)), rods);
    rod.position.copy(at[a]!).lerp(at[b]!, 0.5);
    rod.quaternion.setFromUnitVectors(tmp.v.set(0, 1, 0), d.normalize());
    s.group.add(rod);
  }
  return s;
}

/** Inside a proton or neutron, or one of the particles that have no inside. */
function particleScene(kind: Kind) {
  const s = new Scene();
  const inside = kind === 'proton' || kind === 'neutron' ? quarks(kind) : null;
  const tint = kind === 'up' || kind === 'proton' ? WARM : ICE;
  const random = dice(71);
  if (inside) {
    const at = inside.map(
      (_, i) =>
        new Vector3(
          0.062 * Math.cos((TAU * i) / 3 + 0.44),
          0.062 * Math.sin((TAU * i) / 3 + 0.44),
          i === 1 ? -0.024 : 0.02,
        ),
    );
    const parts = inside.map(
      (q, index): Part => ({
        kind: q,
        index,
        label: q === 'up' ? 'Up quark' : 'Down quark',
        at: at[index]!,
        r: 0.0185,
      }),
    );
    const colours = inside.map((q) => (q === 'up' ? PROTON : new Color(0.03, 0.3, 0.72)));
    const mesh = s.balls(
      at.map((p) => p.toArray()),
      inside.map(() => 0.0165),
      colours,
      parts,
      { roughness: 0.18, emissive: new Color(0.02, 0.03, 0.04) },
    );
    // Gluons are drawn as coils, as in physicists' own diagrams.
    const coils = [0, 1, 2].map((i) => {
      const u: number[] = [];
      const idx: number[] = [];
      const along = 260;
      const sides = 5;
      for (let a = 0; a <= along; a++)
        for (let b = 0; b < sides; b++) u.push(a / along, (b / sides) * TAU, 0);
      for (let a = 0; a < along; a++) {
        for (let b = 0; b < sides; b++) {
          const c = (b + 1) % sides;
          idx.push(
            a * sides + b,
            (a + 1) * sides + b,
            a * sides + c,
            a * sides + c,
            (a + 1) * sides + b,
            (a + 1) * sides + c,
          );
        }
      }
      const g = s.keep(new BufferGeometry());
      g.setAttribute('position', new BufferAttribute(new Float32Array(u), 3));
      g.setIndex(idx);
      const m = s.keep(
        additive(
          `uniform vec3 uFrom, uTo; uniform float uTime, uSeed; varying float vU;
           vec3 path(float u) {
             vec3 d = uTo - uFrom, n = normalize(cross(d, vec3(.2, .3, 1.))), b = normalize(cross(d, n));
             float r = .0085 * smoothstep(0., .16, u) * smoothstep(1., .84, u), k = u * 62. - uTime * 7. + uSeed;
             vec3 sway = (n * sin(uTime * 1.7 + uSeed + u * 5.) + b * cos(uTime * 1.3 + uSeed * 2. + u * 4.)) * .006 * sin(u * 3.14159);
             return mix(uFrom, uTo, u) + sway + (n * cos(k) + b * sin(k)) * r;
           }
           void main() {
             vU = position.x;
             vec3 c = path(vU), t = normalize(path(vU + .002) - path(vU - .002));
             vec3 n = normalize(cross(t, vec3(.31, .87, .39))), b = cross(t, n);
             gl_Position = projectionMatrix * modelViewMatrix * vec4(c + (n * cos(position.y) + b * sin(position.y)) * .00062, 1.);
           }`,
          `uniform float uAlpha, uTime, uAimed, uSeed; varying float vU;
           void main() { float run = pow(.5 + .5 * sin(vU * 12. - uTime * 5. + uSeed), 3.); gl_FragColor = vec4(vec3(.55, .9, 1.) * (.42 + run * .9 + uAimed * 1.5) * uAlpha, 0.); }`,
          {
            uFrom: { value: at[i]!.clone() },
            uTo: { value: at[(i + 1) % 3]!.clone() },
            uTime: s.time,
            uSeed: { value: i * 2.1 },
            uAlpha: s.alpha,
            uAimed: { value: 0 },
          },
        ),
      );
      const coil = new Mesh(g, m);
      coil.frustumCulled = false;
      coil.renderOrder = 4;
      s.group.add(coil);
      const part: Part = { kind: 'gluon', index: i, label: 'Gluon', at: new Vector3(), r: 0.017 };
      s.parts.push(part);
      return { m, part };
    });
    const rest = at.map((p) => p.clone());
    s.moves.push((t) => {
      rest.forEach((p, i) => {
        at[i]!.copy(p).add(
          tmp.v
            .set(Math.sin(t * 1.9 + i * 2), Math.cos(t * 1.6 + i * 1.3), Math.sin(t * 1.4 + i * 4))
            .multiplyScalar(0.0055),
        );
        mesh.setMatrixAt(i, tmp.m.makeScale(0.0165, 0.0165, 0.0165).setPosition(at[i]!));
      });
      mesh.instanceMatrix.needsUpdate = true;
      coils.forEach(({ m, part }, i) => {
        (m.uniforms.uFrom!.value as Vector3).copy(at[i]!);
        (m.uniforms.uTo!.value as Vector3).copy(at[(i + 1) % 3]!);
        part.at.copy(at[i]!).lerp(at[(i + 1) % 3]!, 0.5);
      });
    });
    s.shell(0.112, tint, 0.9);
  } else {
    const colour =
      kind === 'up' ? PROTON : kind === 'down' ? new Color(0.03, 0.3, 0.72) : new Color(0.3, 0.62, 0.8);
    s.balls([[0, 0, 0]], [0.03], [colour], [], { roughness: 0.16, emissive: new Color(0.03, 0.05, 0.06) });
    s.shell(0.048, tint, 2.2);
    s.shell(0.085, tint, 0.55);
  }
  // The restless vacuum around it.
  const dust = new Float32Array(9000 * 3);
  const sign = new Float32Array(9000);
  for (let i = 0; i < 9000; i++) {
    const c = 2 * random() - 1;
    const a = TAU * random();
    const r = (inside ? 0.11 : 0.105) * Math.cbrt(random());
    const f = Math.sqrt(1 - c * c) * r;
    dust[i * 3] = f * Math.cos(a);
    dust[i * 3 + 1] = c * r;
    dust[i * 3 + 2] = f * Math.sin(a);
    sign[i] = random() < 0.12 ? -1 : 1;
  }
  const field = s.cloud(dust, sign, 0.0007, 0.34);
  s.moves.push((t) => field.rotation.set(t * 0.07, t * 0.11, 0));
  return s;
}

function make(place: Place) {
  const e = ELEMENTS[place.z - 1]!;
  if (place.kind === 'atom') return atomScene(e);
  if (place.kind === 'nucleus') return nucleusScene(e);
  if (place.kind === 'orbital') return orbitalScene(e, place.index);
  if (place.kind === 'molecule') return moleculeScene(e);
  return particleScene(place.kind);
}

export class Model {
  readonly group = new Group();
  private now: Scene | null = null;
  private old: Scene | null = null;
  /** Progress from the old view to the new one, and whether that leads inwards. */
  private change = 1;
  private inward = true;
  private clock = 0;
  private aimed: Part | null = null;
  private readonly spare: Scene[] = [];

  constructor() {
    this.group.visible = false;
  }

  /** Builds one of each kind, so that the graphics card has every program ready before it is needed. */
  prepare() {
    for (const kind of ['atom', 'nucleus', 'orbital', 'molecule', 'proton', 'electron'] as const) {
      const s = make({ z: 26, kind, index: 0 });
      s.fade(0.5);
      for (const move of s.moves) move(0, 0);
      this.group.add(s.group);
      this.spare.push(s);
    }
    this.group.visible = true;
  }

  /** The programs stay as long as one material uses them, so the samples are kept but no longer shown. */
  prepared() {
    for (const s of this.spare) s.group.removeFromParent();
    this.group.visible = false;
  }

  show(place: Place | null, inward: boolean) {
    this.old?.dispose();
    this.old = this.now;
    this.now = place ? make(place) : null;
    this.inward = inward;
    this.change = 0;
    this.aimed = null;
    if (this.now) this.group.add(this.now.group);
  }

  get visible() {
    return !!this.now || !!this.old;
  }

  get parts(): readonly Part[] {
    return this.now?.parts ?? [];
  }

  aim(part: Part | null) {
    if (part === this.aimed) return;
    this.aimed = part;
    this.now?.aim(part);
  }

  /** `open` is how far the model is pulled apart, 0 to 1. */
  frame(dt: number, open: number, paused: boolean) {
    if (!paused) this.clock += dt / 1000;
    this.change = Math.min(1, this.change + dt / 520);
    const k = 1 - (1 - this.change) ** 3;
    this.group.visible = this.visible;
    if (this.old) {
      this.pose(this.old, 1 - k, this.inward ? 1 + 2.4 * k : 1 - 0.75 * k, 0);
      if (this.change >= 1) {
        this.old.dispose();
        this.old = null;
      }
    }
    if (this.now) this.pose(this.now, k, this.inward ? 0.25 + 0.75 * k : 2.6 - 1.6 * k, open);
  }

  private pose(s: Scene, alpha: number, scale: number, open: number) {
    s.fade(alpha);
    s.group.scale.setScalar(scale);
    s.time.value = this.clock;
    for (const move of s.moves) move(this.clock, open);
  }
}
