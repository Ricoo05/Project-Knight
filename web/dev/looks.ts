// A bench for the picture alone: gauntlets in known poses, without a camera.
import { ANGLES, defaultShape } from '../src/core/hand-model.ts';
import type { HandPose } from '../src/core/hand-solver.ts';
import { qExp, qMul, RAD } from '../src/core/math.ts';
import { now } from '../src/core/time.ts';
import { Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import { joints, observe, type Person, person, poses } from '../test/synthetic-body.ts';
import { BodyRig } from '../src/render/body-rig.ts';
import type { FinishName } from '../src/render/finishes.ts';
import { HandRig } from '../src/render/rig.ts';
import { type Actor, Stage, type View } from '../src/render/stage.ts';

class Mannequin {
  readonly group = new Group();
  private readonly balls = new Map<string, Mesh>();
  pose(p: Person) {
    for (const [name, at] of Object.entries(joints(p))) {
      let m = this.balls.get(name);
      if (!m) {
        m = new Mesh(new SphereGeometry(name === 'head' ? 0.09 : 0.03, 24, 16), new MeshBasicMaterial({ color: 0xff8855, depthTest: false }));
        m.renderOrder = 9;
        this.balls.set(name, m);
        this.group.add(m);
      }
      m.position.copy(at);
    }
  }
}

const q = new URLSearchParams(location.search);
const BENDS: Record<string, number[][]> = {
  open: [[-14, 2, 0, 4, 4], [5, 1, 4, 3], [0, 1, 4, 3], [-4, 1, 4, 3], [-9, 1, 4, 3]],
  relaxed: [[-4, 8, 0, 14, 12], [3, 12, 16, 9], [0, 14, 18, 10], [-3, 16, 20, 11], [-7, 18, 20, 12]],
  fist: [[6, 36, 0, 48, 45], [0, 78, 98, 62], [0, 80, 98, 62], [0, 80, 98, 62], [0, 80, 98, 62]],
  point: [[6, 30, 0, 40, 40], [0, 4, 8, 5], [0, 80, 98, 62], [0, 80, 98, 62], [0, 80, 98, 62]],
  pinch: [[2, 23, 0, 19, 26], [4, 53, 44, 26], [2, 20, 22, 12], [-3, 13, 18, 10], [-8, 8, 14, 8]],
  middle: [[3, 30, 0, 24, 28], [8, 8, 12, 8], [0, 53, 46, 28], [-4, 24, 28, 16], [-9, 14, 20, 12]],
  two: [[6, 34, 0, 44, 44], [1, 3, 6, 4], [0, 3, 6, 4], [0, 80, 98, 62], [0, 80, 98, 62]],
  v: [[6, 34, 0, 44, 44], [13, 3, 6, 4], [-9, 3, 6, 4], [0, 80, 98, 62], [0, 80, 98, 62]],
  three: [[4, 36, 0, 46, 48], [6, 3, 6, 4], [0, 3, 6, 4], [-6, 3, 6, 4], [0, 80, 98, 62]],
};
/** The user's right hand as the mirror shows it, turned a little so that the pose has depth. */
const SIGNS: Record<string, [number, number, number]> = {
  point: [4, 6, 152],
  pinch: [2, 8, 134],
  middle: [2, 8, 138],
  two: [4, 6, 158],
  v: [2, 6, 160],
  three: [2, 6, 160],
  open: [2, 4, 164],
  fist: [2, 6, 150],
};

/** Turns in degrees: about the view axis, then up and down, then around the forearm. */
function pose(x: number, y: number, z: number, roll: number, pitch: number, yaw: number, bend: string): HandPose {
  const a = new Float64Array(4);
  const b = new Float64Array(4);
  const c = new Float64Array(4);
  const t = new Float64Array(4);
  const r = new Float64Array(4);
  qExp(a, 0, 0, roll * RAD);
  qExp(b, pitch * RAD, 0, 0);
  qExp(c, 0, yaw * RAD, 0);
  qMul(t, a, b);
  qMul(r, t, c);
  return { position: Float64Array.of(x, y, z), rotation: r, angles: Float64Array.from(BENDS[bend]!.flat().map((v) => v * RAD)).slice(0, ANGLES), error: 2 };
}

const LENS = { tan: 0.65, aspect: 16 / 9 };
const stage = new Stage(document.querySelector('canvas')!);
const shape = defaultShape();
const setups: Record<string, [HandPose, 1 | -1, number[] | null][]> = {
  backs: [
    [pose(0.15, -0.07, -0.5, -10, -8, 12, 'relaxed'), 1, null],
    [pose(-0.15, -0.07, -0.5, 10, -8, -12, 'relaxed'), -1, null],
  ],
  palms: [
    [pose(-0.13, -0.05, -0.42, 6, 6, 172, 'open'), 1, null],
    [pose(0.14, -0.05, -0.46, -8, 4, -168, 'open'), -1, null],
  ],
  mixed: [
    [pose(0.12, -0.06, -0.4, -14, -20, 38, 'fist'), 1, null],
    [pose(-0.13, -0.05, -0.42, 14, 4, -160, 'pinch'), -1, null],
  ],
  close: [[pose(0.02, -0.07, -0.27, -8, -14, 20, 'relaxed'), 1, null]],
  sign: [],
  // Hands on the body, measured a little too far away.
  touch: [
    [pose(0.07, -0.28, -0.8, -8, -6, 160, 'open'), -1, null],
    [pose(-0.09, -0.02, -0.86, 8, -6, -160, 'pinch'), 1, null],
  ],
  desk: [
    [pose(0.2, -0.2, -0.55, -8, -6, 160, 'open'), -1, null],
    [pose(-0.22, -0.18, -0.52, 8, -6, -160, 'open'), 1, null],
  ],
};
const showSign = (name: string) => {
  const [roll, pitch, yaw] = SIGNS[name]!;
  setups.sign = [[pose(0.004, -0.098, -0.4, roll, pitch, -yaw, name), -1, null]];
};
showSign(q.get('sign') ?? 'open');
const rigs = [new HandRig(), new HandRig()];
let assembly = Number(q.get('assembly') ?? 1);
const power = Number(q.get('power') ?? 0.85);
stage.view = (q.get('view') ?? 'hologram') as View;
const resize = () => stage.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 1.5));
resize();
addEventListener('resize', resize);
await stage.load(new URL('/', location.href).href, (q.get('finish') ?? 'midnight') as FinishName);
if (q.has('photo')) {
  const b = await createImageBitmap(await (await fetch(q.get('photo')!)).blob());
  stage.setVideo(b.width, b.height, 0.65);
  stage.showFrame(b);
  stage.view = 'suit';
}
await stage.warmUp();
let last = now();
// A simulated person: grey bones where the body is, and the suit where the tracking puts it.
const who: Person | null = q.has('body') ? { ...person(), ...poses[q.get('body')!] } : null;
const body = new BodyRig();
let suited = Number(q.get('suited') ?? 1);
const mannequin = new Mannequin();
if (who && q.has('bones')) stage.guest.add(mannequin.group);
let clock = 0;
let frames = 0;
Object.assign(window, { showSign, stage, setAssembly: (v: number) => (assembly = v), setSuited: (v: number) => (suited = v), rig: body, frames: () => frames });
const loop = () => {
  const t = now();
  const dt = t - last;
  last = t;
  const actors = setups[q.get('hands') ?? 'backs']!.map(([p, side, arm], i): Actor => {
    rigs[i]!.update(p, shape, side, arm, dt);
    return { rig: rigs[i]!, assembly, power, shot: Number(q.get('shot') ?? 99), image: null };
  });
  let dressed = null;
  if (who) {
    for (let i = 0; i < (frames ? 1 : 12); i++) {
      clock += 33;
      const seen = observe(who, clock, LENS);
      body.seeFace(seen.face, LENS);
      body.seeBody(seen.body, LENS);
      if (q.has('hands')) for (const r of [rigs[0]!, rigs[1]!]) r.approach(body.room(r.kin.joints));
      body.update(clock, 33, q.has('hands') ? [rigs[0]!.kin.joints, rigs[1]!.kin.joints] : [null, null]);
    }
    mannequin.pose(who);
    dressed = { rig: body, assembly: suited, power: suited > 0.65 ? 1 : 0, eyes: suited >= 1 ? 1 : 0 };
  }
  stage.draw(t, dt, who && !q.has('hands') ? [] : actors, dressed);
  frames++;
  if (frames === 30) document.title = 'ready';
  requestAnimationFrame(loop);
};
loop();
