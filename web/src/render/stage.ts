// The 3D picture. Owns the renderer and knows nothing about gestures, voice or the interface.

import {
  AdditiveBlending,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  type Vector2,
  Vector3,
  type Vector4,
  WebGLRenderer,
} from 'three';
import { clamp, lerp } from '../core/math.ts';
import { Armour, ArmourLook, loadArmour } from './armour.ts';
import type { BodyRig } from './body-rig.ts';
import { Compositor, GRIPS } from './compositor.ts';
import type { FinishName } from './finishes.ts';
import { Floor } from './floor.ts';
import { aim, keyLight, studioLight } from './light.ts';
import type { HandRig } from './rig.ts';

export type View = 'suit' | 'hologram' | 'vision';

/** One hand to draw. */
export interface Actor {
  rig: HandRig;
  assembly: number;
  power: number;
  /** Seconds since the last shot. */
  shot: number;
  /** Mirrored image fractions of the 21 joints in the camera frame on screen, or null without one. */
  image: Float32Array | null;
}

/** The suit on the body. */
export interface BodyActor {
  rig: BodyRig;
  assembly: number;
  /** Light on the chest and in the visor, 0 to 1. */
  power: number;
  eyes: number;
}

/** Joints that hold the camera image to the armour. */
const HOLD = [0, 5, 17, 2, 4, 8, 12, 16, 20];

export class Stage {
  readonly renderer: WebGLRenderer;
  readonly camera = new PerspectiveCamera(45, 1, 0.03, 12);
  readonly compositor = new Compositor();
  look!: ArmourLook;
  view: View = 'suit';
  width = 1;
  height = 1;
  /** Size of the 3D picture relative to the window, lowered on slow computers. */
  quality = 1;
  /** Window to video coordinates. */
  readonly cover = { sx: 1, sy: 1, ox: 0, oy: 0 };
  readonly floor = new Floor();
  /** Whether the hologram view has a floor. */
  ground = true;
  /** Pixels at the edges that the vision view leaves free for the visor and a panel. */
  inset = { left: 0, right: 0, top: 0, bottom: 0 };
  /** A place across the camera image that stays in the middle of a narrow window, 0 to 1. */
  focus = 0.5;
  /** The face, in shares of the window: centre, size, and how much the light gathers on it. */
  readonly spot = { x: 0.5, y: 0.45, size: 0.4, strength: 0 };
  /** Draws on top of the finished picture. */
  overlay: ((renderer: WebGLRenderer, time: number, dt: number) => void) | null = null;
  /** Position of the viewer's head in metres, for the hologram's depth. Null keeps the view straight. */
  head: { x: number; y: number; z: number } | null = null;

  /** Something else in the space between the hands, for the element lab. */
  readonly guest = new Group();
  /** Where the guest is and how large, so that light falls on it. Null without one. */
  subject: { at: Vector3; radius: number } | null = null;

  private readonly scene = new Scene();
  private readonly key = keyLight();
  private armours: Armour[] = [];
  private suit!: Armour;
  private beams: Mesh<CylinderGeometry, ShaderMaterial>[] = [];
  private ratio = 1;
  private videoWidth = 1280;
  private videoHeight = 720;
  private tan = 0.65;
  private cameraMix = 0;
  private analysis = 0;
  private hasFrame = false;
  private flash = 0;
  private readonly eye = new Vector3();
  /** Where the whole camera image lies in the window, in pixels: left, top, width, height. */
  private readonly rect = [0, 0, 1, 1];
  private readonly wish = [0, 0, 1, 1];
  private placed = false;
  private readonly centre = new Vector3();
  private readonly lamp = new Vector3(-0.35, 0.75, 0.75);
  private readonly v = new Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      stencil: false,
      depth: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setClearColor(new Color(0, 0, 0), 0);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.scene.matrixWorldAutoUpdate = true;
  }

  async load(base: string, finish: FinishName) {
    const asset = await loadArmour(base);
    this.look = new ArmourLook(asset, finish);
    this.scene.environment = studioLight(this.renderer);
    this.scene.environmentIntensity = 1;
    this.scene.add(this.key, this.key.target, this.floor.group, this.guest);
    for (let i = 0; i < 2; i++) {
      const a = new Armour(asset.gauntlet, this.look);
      this.armours.push(a);
      this.scene.add(a.group);
      const beam = makeBeam();
      this.beams.push(beam);
      this.scene.add(beam);
    }
    this.suit = new Armour(asset.suit, this.look);
    this.scene.add(this.suit.group);
    for (const { shade, etch, etchMirrored } of [asset.gauntlet, asset.suit])
      for (const t of [shade, etch, etchMirrored]) this.renderer.initTexture(t);
    this.renderer.initTexture(asset.grain);
    this.renderer.initTexture(asset.scratches);
  }

  /** Compiles every shader before the first real frame, so nothing stutters later. */
  async warmUp() {
    this.suit.group.visible = true;
    for (const a of this.armours) a.group.visible = true;
    for (const b of this.beams) b.visible = true;
    this.floor.group.visible = true;
    await this.renderer.compileAsync(this.scene, this.camera);
    for (let i = 0; i < 2; i++) this.paint();
    this.suit.group.visible = false;
    for (const a of this.armours) a.group.visible = false;
    for (const b of this.beams) b.visible = false;
    this.floor.group.visible = false;
  }

  resize(width: number, height: number, ratio: number) {
    this.width = width;
    this.height = height;
    this.ratio = ratio;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false);
    this.placed = false;
    this.applyQuality();
  }

  applyQuality(quality = this.quality) {
    this.quality = quality;
    const k = this.ratio * quality;
    this.compositor.resize(Math.max(8, Math.round(this.width * k)), Math.max(8, Math.round(this.height * k)));
  }

  /** `tan` is the tangent of half the camera's horizontal field of view. */
  setVideo(width: number, height: number, tan: number) {
    if (width === this.videoWidth && height === this.videoHeight && tan === this.tan) return;
    this.videoWidth = width;
    this.videoHeight = height;
    this.tan = tan;
    (this.compositor.final.uniforms.uVideoTexel!.value as Vector2).set(1 / width, 1 / height);
    this.placed = false;
  }

  showFrame(frame: VideoFrame | ImageBitmap) {
    const { video } = this.compositor;
    video.setFrame(frame as VideoFrame);
    // Copied to the graphics card right away. The frame may be closed before the next picture is drawn.
    this.renderer.initTexture(video);
    this.hasFrame = true;
  }

  dropFrame() {
    this.hasFrame = false;
  }

  change(finish: FinishName) {
    this.look.change(finish);
  }

  /** Window position in pixels of a point in camera space. Returns false behind the viewer. */
  project(x: number, y: number, z: number, out: { x: number; y: number }) {
    this.v.set(x, y, z).project(this.camera);
    out.x = (this.v.x * 0.5 + 0.5) * this.width;
    out.y = (0.5 - this.v.y * 0.5) * this.height;
    return z < this.camera.position.z - 0.02;
  }

  /** The line of sight through a point of the window. */
  ray(x: number, y: number, from: Vector3, along: Vector3) {
    from.copy(this.camera.position);
    along
      .set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5)
      .unproject(this.camera)
      .sub(from)
      .normalize();
  }

  /** Window position in pixels of a point of the mirrored camera image. */
  fromImage(x: number, y: number, out: { x: number; y: number }) {
    const c = this.cover;
    out.x = ((x - c.ox) / c.sx) * this.width;
    out.y = (1 - (1 - y - c.oy) / c.sy) * this.height;
  }

  /** Pixels that one metre covers at a distance of `depth` metres. */
  perMetre(depth: number) {
    return this.rect[2]! / (2 * this.tan * Math.max(0.1, depth));
  }

  draw(time: number, dt: number, actors: readonly Actor[], body: BodyActor | null = null) {
    this.fit(dt);
    const u = this.compositor.final.uniforms;
    const ease = 1 - Math.exp(-dt / 160);
    const wantCamera = this.view !== 'hologram' && this.hasFrame ? 1 : 0;
    this.cameraMix = settle(this.cameraMix, wantCamera, ease);
    this.analysis = settle(this.analysis, this.view === 'vision' ? 1 : 0, ease);
    this.moveEye(ease);
    this.look.update(time, dt);
    const { floor } = this;
    floor.alpha.value = settle(floor.alpha.value, this.view === 'hologram' && this.ground ? 1 : 0, ease);
    floor.group.visible = floor.alpha.value > 0;
    if (floor.group.visible) floor.update(actors.map((a) => ({ rig: a.rig, alpha: a.assembly })));

    const lamps = u.uLamp!.value as Vector4[];
    const shocks = u.uShock!.value as Vector4[];
    const reach = u.uReach!.value as Float32Array;
    const spot = { x: 0, y: 0 };
    let light = 0;
    this.centre.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      const actor = actors[i];
      const armour = this.armours[i]!;
      const beam = this.beams[i]!;
      armour.group.visible = !!actor && actor.assembly > 0 && this.view !== 'vision';
      beam.visible = armour.group.visible && !!actor && actor.shot < 0.4;
      if (!actor || !armour.group.visible) {
        lamps[i]!.w = shocks[i]!.w = 0;
        reach.fill(0, i * GRIPS, (i + 1) * GRIPS);
        continue;
      }
      const { rig } = actor;
      armour.assembly = actor.assembly;
      armour.power = actor.power;
      armour.front = beam.material.uniforms.uFront!.value = !!body && body.assembly > 0;
      armour.place(rig);
      light++;
      this.centre.add(this.v.fromArray(rig.kin.joints, 27));

      this.project(rig.lens[0]!, rig.lens[1]!, rig.lens[2]!, spot);
      const towards = clamp(rig.facing[2]! * 1.4 - 0.1);
      const depth = Math.max(0.15, -rig.lens[2]!);
      const strength = Math.max(0, actor.power - 0.12) * actor.assembly;
      lamps[i]!.set(
        spot.x / this.width,
        1 - spot.y / this.height,
        0.085 / depth,
        strength * (0.12 + 0.88 * towards) * 0.5,
      );
      shocks[i]!.set(
        spot.x / this.width,
        1 - spot.y / this.height,
        actor.shot,
        actor.shot < 1.4 ? 0.35 + 0.65 * towards : 0,
      );
      if (beam.visible) this.aimBeam(beam, rig, actor.shot);
      this.hold(i, actor);
    }
    const { subject, suit } = this;
    suit.group.visible = !!body && body.assembly > 0 && this.view !== 'vision';
    if (body && suit.group.visible) {
      suit.assembly = body.assembly;
      suit.power = body.power;
      suit.eyes = body.eyes;
      suit.placeBody(body.rig);
      light++;
      this.centre.add(body.rig.chest);
    }
    if (subject) {
      light++;
      this.centre.add(subject.at);
    }
    if (light) {
      this.centre.multiplyScalar(1 / light);
      let spread = subject ? subject.at.distanceTo(this.centre) + subject.radius : 0.2;
      if (body && suit.group.visible)
        spread = Math.max(spread, body.rig.chest.distanceTo(this.centre) + 0.42 * body.rig.scale);
      for (let i = 0; i < 2; i++)
        if (actors[i] && this.armours[i]!.group.visible)
          spread = Math.max(
            spread,
            this.v.fromArray(actors[i]!.rig.kin.joints, 27).distanceTo(this.centre) + 0.2,
          );
      aim(this.key, this.centre, spread, this.lamp);
    }
    const youngest = Math.min(actors[0]?.shot ?? 99, actors[1]?.shot ?? 99);
    this.flash = youngest < 0.5 ? Math.exp(-youngest * 16) * 0.22 : 0;
    u.uFlash!.value = this.flash;
    u.uCamera!.value = this.cameraMix;
    u.uAnalysis!.value = this.analysis;
    u.uTime!.value = (time / 1000) % 600;
    const face = this.spot;
    (u.uSpot!.value as Vector4).set(face.x, 1 - face.y, face.size, face.strength);
    this.paint();
    this.overlay?.(this.renderer, time, dt);
  }

  private paint() {
    const { renderer, compositor, scene, camera } = this;
    renderer.info.reset();
    renderer.setRenderTarget(compositor.scene);
    renderer.clear();
    renderer.render(scene, camera);
    compositor.render(renderer);
  }

  /** The camera sees a moment ago. Tell the compositor how far each part of the hand has moved since. */
  private hold(i: number, actor: Actor) {
    const u = this.compositor.final.uniforms;
    const reach = u.uReach!.value as Float32Array;
    const grips = u.uGrip!.value as Vector4[];
    const { joints } = actor.rig.kin;
    const shown = { x: 0, y: 0 };
    const seen = { x: 0, y: 0 };
    const depth = Math.max(0.15, -joints[29]!);
    const palm = (0.085 * this.perMetre(depth)) / this.height;
    for (let k = 0; k < GRIPS; k++) {
      const j = HOLD[k]!;
      const n = i * GRIPS + k;
      if (!actor.image || this.view !== 'suit') {
        reach[n] = 0;
        continue;
      }
      this.project(joints[j * 3]!, joints[j * 3 + 1]!, joints[j * 3 + 2]!, shown);
      this.fromImage(actor.image[j * 3]!, actor.image[j * 3 + 1]!, seen);
      grips[n]!.set(
        shown.x / this.width,
        1 - shown.y / this.height,
        (shown.x - seen.x) / this.width,
        (seen.y - shown.y) / this.height,
      );
      reach[n] = palm * (k < 3 ? 0.95 : 0.5);
    }
  }

  private aimBeam(beam: Mesh<CylinderGeometry, ShaderMaterial>, rig: HandRig, shot: number) {
    beam.position.fromArray(rig.lens);
    this.v.fromArray(rig.facing);
    beam.quaternion.setFromUnitVectors(UP, this.v);
    beam.scale.set(rig.scale, 1, rig.scale);
    beam.material.uniforms.uAge!.value = shot;
  }

  private moveEye(ease: number) {
    const { camera, eye } = this;
    // In the hologram view the window becomes a real window: move your head and you see around the armour.
    const free = this.view === 'hologram' ? 1 : 0;
    const h = this.head;
    const tx = h ? clamp(h.x, -0.3, 0.3) * 0.55 * free : 0;
    const ty = h ? clamp(h.y, -0.2, 0.2) * 0.45 * free : 0;
    eye.x = settle(eye.x, tx, ease * 0.6);
    eye.y = settle(eye.y, ty, ease * 0.6);
    camera.position.set(eye.x, eye.y, 0);
    // The part of the camera's view that the window shows, moved sideways with the eye. The plane that stays still
    // sits where hands usually are.
    const { sx, sy, ox, oy } = this.cover;
    const { near } = camera;
    const tanY = (this.tan * this.videoHeight) / this.videoWidth;
    const k = 1 / 0.55;
    const left = (ox - 0.5) * 2 * this.tan - eye.x * k;
    const right = (ox + sx - 0.5) * 2 * this.tan - eye.x * k;
    const bottom = (oy - 0.5) * 2 * tanY - eye.y * k;
    const top = (oy + sy - 0.5) * 2 * tanY - eye.y * k;
    const e = camera.projectionMatrix;
    e.makePerspective(
      left * near,
      right * near,
      top * near,
      bottom * near,
      near,
      camera.far,
      camera.coordinateSystem,
      camera.reversedDepth,
    );
    camera.projectionMatrixInverse.copy(e).invert();
    camera.updateMatrixWorld();
    (this.compositor.final.uniforms.uShift!.value as Vector2).set(-eye.x * 0.5, -eye.y * 0.5);
  }

  /**
   * The camera image fills the window, and what does not fit is cut off. The vision view shows all of it, next to
   * the panel. Changing between the two glides.
   */
  private fit(dt: number) {
    const { rect, wish, cover: c } = this;
    const whole = this.view === 'vision';
    const { left, right, top, bottom } = this.inset;
    const w = this.width - (whole ? left + right : 0);
    const h = this.height - (whole ? top + bottom : 0);
    const scale = (whole ? Math.min : Math.max)(w / this.videoWidth, h / this.videoHeight);
    wish[2] = this.videoWidth * scale;
    wish[3] = this.videoHeight * scale;
    wish[0] = whole ? left + (w - wish[2]) / 2 : clamp(w / 2 - this.focus * wish[2], w - wish[2], 0);
    wish[1] = (h - wish[3]) / 2 + (whole ? top : 0);
    const ease = this.placed ? 1 - Math.exp(-dt / 90) : 1;
    let moved = !this.placed;
    for (let i = 0; i < 4; i++) {
      const d = wish[i]! - rect[i]!;
      if (d === 0) continue;
      rect[i] = Math.abs(d) < 0.4 ? wish[i]! : rect[i]! + d * ease;
      moved = true;
    }
    this.placed = true;
    if (!moved) return;
    c.sx = this.width / rect[2]!;
    c.sy = this.height / rect[3]!;
    c.ox = -rect[0]! / rect[2]!;
    c.oy = 1 - (this.height - rect[1]!) / rect[3]!;
    const u = this.compositor.final.uniforms;
    (u.uCover!.value as Vector4).set(c.sx, c.sy, c.ox, c.oy);
    (u.uSize!.value as Vector2).set(this.width, this.height);
  }
}

const UP = new Vector3(0, 1, 0);
const settle = (from: number, to: number, k: number) =>
  Math.abs(to - from) < 0.002 ? to : lerp(from, to, k);

/** The shot, seen from the side: a cone of light that leaves the palm. */
function makeBeam() {
  const g = new CylinderGeometry(0.03, 0.0095, 1.3, 40, 24, true);
  g.translate(0, 0.65, 0);
  const m = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true,
    side: DoubleSide,
    uniforms: { uAge: { value: 0 }, uFront: { value: false } },
    vertexShader: /* glsl */ `
      uniform bool uFront; varying float vAlong; varying vec3 vN, vV;
      void main() {
        vAlong = position.y / 1.3;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        vN = normalMatrix * normal; vV = -p.xyz;
        gl_Position = projectionMatrix * p;
        if (uFront) gl_Position.z = .5 * (gl_Position.z - gl_Position.w);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uAge; varying float vAlong; varying vec3 vN, vV;
      void main() {
        float core = pow(abs(dot(normalize(vN), normalize(vV))) + 1e-4, 2.);
        float head = 1. - smoothstep(uAge * 9. - .3, uAge * 9., vAlong);
        float k = core * head * exp(-uAge * 11.) * pow(max(0., 1. - vAlong), 1.4);
        gl_FragColor = vec4(vec3(.42, .8, 1.) * k * 7., 0.);
      }`,
  });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false;
  mesh.visible = false;
  return mesh;
}
