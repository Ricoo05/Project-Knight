// The conductor: camera frames in, pictures and actions out.

import { AirCursor, type AirHit } from '../core/air-cursor.ts';
import { type DesktopAction, DesktopControl } from '../core/desktop.ts';
import type { HandFeatures, Sign } from '../core/gestures.ts';
import { clamp, dist3 } from '../core/math.ts';
import { now } from '../core/time.ts';
import type { Side } from '../core/tracker.ts';
import { fromHost, hosted, toHost } from '../host/bridge.ts';
import { Lab, useLab } from '../lab/lab.ts';
import type { Part } from '../lab/model.ts';
import { BodyRig, type Wrists } from '../render/body-rig.ts';
import { FINISH_NAMES } from '../render/finishes.ts';
import { HandRig } from '../render/rig.ts';
import { type Actor, type BodyActor, Stage } from '../render/stage.ts';
import { type BodyEvent, BodySuit, Suit, type SuitEvent } from '../render/suit.ts';
import { type LiveHand, Vision } from '../vision/engine.ts';
import { Visor } from '../visor/visor.ts';
import type { HandsFrame } from '../workers/messages.ts';
import { Journal } from './journal.ts';
import { Pace } from './pace.ts';
import { change, get, type Mode, notice, set, showing, useKnight } from './store.ts';

const SIDES: readonly Side[] = ['left', 'right'];
/** The armour is a little larger than the hand inside it. */
const FIT = 1.07;
/** From drawing a picture to seeing it on the display. */
const DISPLAY_DELAY = 14;
/** A webcam needs time to expose and send a picture before it reaches this program. This much is made up for. */
const CAMERA_DELAY = 15;
/** Never guess further ahead than this. */
const HORIZON = 140;
const FINGERTIP = 0.017;
/** A hand that is missing for less than this many milliseconds was only blinked away by the network. */
const BLINK = 240;
/** Milliseconds between two camera pictures from which movement looks jerky. */
const SLOW = 42;

/** Everything about one hand that the instruments show. */
export interface HandView {
  side: Side;
  live: LiveHand | null;
  rig: HandRig;
  suit: Suit;
  /** 0 to 1: how much of it is on screen. */
  fade: number;
  features: HandFeatures | null;
  sign: Sign | null;
  /** Metres. */
  distance: number;
  pinch: number;
  /** Cosine towards the viewer. */
  facing: number;
  /** How much closer than measured it is drawn, so that it stays in front of the suit. */
  near: number;
}

export type KnightEvent = SuitEvent | BodyEvent | 'finish' | 'armed' | 'released' | 'press' | 'mode';

export class Knight {
  readonly vision = new Vision();
  readonly stage: Stage;
  readonly visor: Visor;
  readonly pace = new Pace();
  readonly air = new AirCursor<HTMLElement | Part>();
  readonly lab: Lab;
  readonly control: DesktopControl;
  readonly views: Record<Side, HandView>;
  /** The suit on the rest of the body. */
  readonly body = { rig: new BodyRig(), suit: new BodySuit() };
  /** 0 to 1 while a pose is being held, and what it will do. */
  hold = { label: '', progress: 0 };
  /** Milliseconds from a camera frame to the picture that shows it, and how far ahead the hand was predicted. */
  delay = 0;
  ahead = 0;
  /** Milliseconds of work per picture. */
  cost = 0;
  onEvent: (event: KnightEvent, side: Side | null) => void = () => undefined;
  /** After every picture. */
  onDraw: () => void = () => undefined;
  /** Elements that move with every picture, set by the interface while they exist. */
  bar: HTMLElement | null = null;

  private last = now();
  private readonly journal: Journal;
  private warned = false;
  private readonly elbow = new Float64Array(3);
  private faceTime = 0;
  private bodyTime = 0;
  private lastBeat = 0;
  private stopped = false;
  private hovered: HTMLElement | Part | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.stage = new Stage(canvas);
    this.visor = new Visor(this);
    this.journal = new Journal(this);
    this.lab = new Lab(this.stage);
    this.lab.listen(canvas, () => showing() === 'elements' && !!useLab.getState().place);
    this.control = new DesktopControl((action) => this.act(action));
    this.control.pointer.setReach(get().settings.reach);
    this.views = { left: this.view('left'), right: this.view('right') };
    this.vision.onFrame = (frame) => this.see(frame);
    this.vision.onState = () => set({ camera: this.vision.state, problem: this.vision.problem });
    this.vision.onContext = (r) => {
      if (r.type === 'light') this.stage.look?.room(r.sides, showing() === 'suit' ? 0.75 : 0);
    };
    fromHost((m) => {
      if (m.type === 'armed') this.arm(m.on, m.why);
      else if (m.type === 'window') {
        set({ compact: m.compact, immersive: m.immersive });
        this.control.compact = m.compact;
      } else if (m.type === 'machine') this.visor.machine = m;
    });
    useKnight.subscribe((s, old) => {
      if (s.settings.reach !== old.settings.reach) this.control.pointer.setReach(s.settings.reach);
      if (s.settings.finish !== old.settings.finish) {
        this.stage.change(s.settings.finish);
        this.onEvent('finish', null);
      }
      if (s.settings.objects !== old.settings.objects) this.watch();
      if (s.mode !== old.mode && s.mode !== 'elements') this.lab.table();
      if (showing(s) !== showing(old)) this.enter(showing(s));
      else if (s.compact !== old.compact || s.suited !== old.suited) this.watch();
      if (s.mode !== old.mode || s.panel !== old.panel) this.place();
      if (s.settings.camera !== old.settings.camera || s.settings.view !== old.settings.view)
        void this.start();
    });
    addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** Everything the interface knows, for tests and measurements. */
  get state() {
    return get();
  }

  async load() {
    const base = new URL('.', document.baseURI).href;
    const { finish } = get().settings;
    const step = async (name: 'vision' | 'armour', job: Promise<unknown>) => {
      try {
        await job;
        set((s) => ({ boot: { ...s.boot, [name]: 'done' } }));
      } catch (e) {
        set((s) => ({ boot: { ...s.boot, [name]: 'failed' } }));
        throw e;
      }
    };
    await Promise.all([
      step('vision', this.vision.load()),
      step(
        'armour',
        this.stage.load(base, finish).then(async () => {
          this.lab.model.prepare();
          await this.visor.pen.type.load();
          await this.visor.pen.warm(this.stage.renderer);
          await this.stage.warmUp();
          this.lab.model.prepared();
        }),
      ),
    ]);
    this.stage.overlay = (renderer, time, dt) => {
      this.visor.draw(time, dt);
      this.visor.pen.render(renderer);
    };
    this.enter(showing());
    this.last = now();
    requestAnimationFrame(this.frame);
  }

  async start() {
    const { camera, view } = get().settings;
    await this.vision.start(camera || undefined, view || undefined);
  }

  /** Opens or closes the camera. Closed, no picture is kept. */
  async look(on: boolean) {
    if (on) {
      await this.start();
      return;
    }
    this.arm(false, 'camera');
    this.vision.stop();
    this.stage.dropFrame();
    set({ left: null, right: null });
  }

  stop() {
    this.stopped = true;
    this.vision.stop();
  }

  fire(side?: Side) {
    const ready = SIDES.filter((s) => this.views[s].live && (!side || s === side));
    for (const s of ready) this.views[s].suit.fire();
    return ready.length > 0;
  }

  /** "Suit up": the whole suit comes on from the beginning, wherever somebody is and whatever was on before. */
  suitUp() {
    change({ worn: true }, true);
    set({ suited: true });
    this.body.suit.again();
    if (showing() === 'vision' || showing() === 'elements') set({ mode: 'suit', panel: null });
    for (const s of SIDES) this.views[s].suit.again();
  }

  /** "Suit down": everything comes off, the gauntlets too. */
  suitDown() {
    change({ worn: false }, true);
    set({ suited: false });
  }

  nextFinish() {
    const names = FINISH_NAMES;
    change({ finish: names[(names.indexOf(get().settings.finish) + 1) % names.length]! });
  }

  /** Taking control from the interface or by voice. Gestures and Windows go through here as well. */
  arm(on: boolean, why: string) {
    if (on && !hosted) {
      notice('Desktop control needs the Knight app. This is only the page.');
      this.control.setArmed(false, now());
      return;
    }
    if (this.control.armed !== on) this.control.setArmed(on, now());
    if (get().armed === on) return;
    set({ armed: on });
    if (why !== 'host') toHost({ type: 'arm', on, why });
    this.onEvent(on ? 'armed' : 'released', null);
  }

  private act(action: DesktopAction) {
    if (action.type === 'arm') this.arm(action.on, action.why);
    else if (action.type === 'finish') this.nextFinish();
    else if (action.type === 'studio') toHost({ type: 'window', op: 'studio' });
    else toHost(action);
  }

  private enter(mode: Mode) {
    this.stage.view = mode === 'elements' ? 'hologram' : mode;
    this.watch();
    this.onEvent('mode', null);
  }

  /** Every view gets what it shows. The lens on the eye needs all pictures, a head-up tape does not. */
  private watch() {
    const { compact, settings, suited } = get();
    const mode = showing();
    const dressed = suited && (mode === 'suit' || mode === 'hologram');
    const face = dressed ? 0 : compact || mode === 'elements' ? 180 : mode === 'hologram' ? 70 : 0;
    this.vision.enable({ face, body: dressed ? 45 : 85, objects: settings.objects });
  }

  private view(side: Side): HandView {
    return {
      side,
      live: null,
      rig: new HandRig(),
      suit: new Suit(),
      fade: 0,
      features: null,
      sign: null,
      distance: 0,
      pinch: 0,
      facing: 0,
      near: 1,
    };
  }

  private resize() {
    // Above 1.5 the extra pixels cost much and show little.
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    this.stage.resize(innerWidth, innerHeight, ratio);
    this.visor.resize(innerWidth, innerHeight, ratio);
    this.place();
  }

  /** The vision view shows the whole camera image in the opening of the visor. */
  private place() {
    this.visor.arrange();
    const { open, k, w, h } = this.visor.layout;
    this.stage.inset = {
      left: open.x0 + (get().panel === 'help' ? 0 : 352 * k),
      right: w - open.x1,
      top: open.y0 + 14 * k,
      bottom: h - open.y1 + 14 * k,
    };
  }

  /** A new camera frame: decide what the hands mean. */
  private see(frame: HandsFrame) {
    const { stage, vision } = this;
    stage.setVideo(frame.width, frame.height, Math.tan((vision.view * Math.PI) / 360));
    stage.showFrame(frame.frame);
    // Everything on screen is as quick as the camera, and in the dark a webcam takes its time.
    if (!this.warned && vision.frames > 150 && frame.gain > 1.15 && frame.period > SLOW) {
      this.warned = true;
      const rate = Math.round(1000 / frame.period);
      notice(
        `Your camera only sees ${rate} pictures a second, because it is dark. A lamp in front of you helps.`,
        9000,
      );
    }
    vision.prune(now());
    const known = [...vision.hands.values()];
    const hands = known.filter((h) => h.time === frame.time);
    const aspect = frame.width / frame.height;
    for (const side of SIDES) {
      const sign = known.find((h) => h.side === side)?.seen.sign ?? null;
      if (get()[side] !== sign) set(side === 'left' ? { left: sign } : { right: sign });
    }

    // One picture without a hand that was there a moment ago means nothing. Everything waits for the next one.
    if (!hands.length && known.some((h) => frame.time - h.time < BLINK)) return;
    const list = hands.map((h) => ({ side: h.side, features: h.seen.features, image: h.seen.image }));
    if (showing() === 'elements' && !this.control.armed) {
      this.lab.handle(this.views, frame.time, this.point(hands, aspect, frame.time));
      this.hold = this.lab.hold;
      return;
    }
    // In front of the page, a pointing hand uses the page. In control of Windows, it moves the mouse.
    if (!this.control.armed && this.point(hands, aspect, frame.time)) {
      this.hold = { label: '', progress: 0 };
      return;
    }
    const status = this.control.update(list, frame.time, aspect);
    this.hold = { label: status.label, progress: status.progress };
    if (get().status !== status.label) set({ status: status.label });
  }

  /** Lets a hand press buttons of the page. Returns true while it does. */
  private point(hands: LiveHand[], aspect: number, time: number) {
    if (get().compact) return false;
    const lead = hands.find(
      (h) => h.seen.features.point || (this.air.state.visible && h.seen.features.pinch < 0.5),
    );
    if (!lead) {
      this.air.reset();
      this.hover(null);
      return false;
    }
    const target = this.air.update(lead.seen.features, lead.seen.image, aspect, time, (x, y) =>
      this.under(x, y),
    );
    this.hover(this.air.state.visible ? this.air.state.target : null);
    if (target) {
      this.onEvent('press', lead.side);
      if (target instanceof HTMLElement) target.click();
      else this.lab.press(target);
    }
    return this.air.state.visible;
  }

  /** The control under a point of the window. Small ones attract the pointer from a little way off. */
  private under(x: number, y: number): AirHit<HTMLElement | Part> | null {
    const px = x * innerWidth;
    const py = y * innerHeight;
    for (const [dx, dy] of [
      [0, 0],
      [0, -14],
      [0, 14],
      [-14, 0],
      [14, 0],
      [0, -26],
      [0, 26],
    ] as const) {
      const el = document.elementFromPoint(px + dx, py + dy)?.closest<HTMLElement>('[data-air]');
      if (el && !(el as HTMLButtonElement).disabled)
        return { target: el, dwell: Number(el.dataset.dwell ?? 0) };
    }
    const part = get().mode === 'elements' ? this.lab.pick(px, py, 18) : null;
    return part && { target: part, dwell: 0 };
  }

  private hover(target: HTMLElement | Part | null) {
    if (target === this.hovered) return;
    if (this.hovered instanceof HTMLElement) this.hovered.removeAttribute('data-hover');
    this.hovered = target;
    const el = target instanceof HTMLElement ? target : null;
    el?.setAttribute('data-hover', '');
    this.visor.hot = el?.dataset.hot ?? '';
    if (el?.dataset.z) this.lab.aim(Number(el.dataset.z));
    this.lab.highlight(target && !el ? (target as Part) : null);
  }

  private readonly frame = () => {
    if (this.stopped) return;
    requestAnimationFrame(this.frame);
    const t = now();
    const dt = clamp(t - this.last, 1, 100);
    this.last = t;
    const { stage, vision, views } = this;
    const { settings, camera, compact } = get();
    const mode = showing();

    vision.prune(t);
    const newest = vision.latest;
    this.delay += ((newest ? t - newest.time : 0) - this.delay) * 0.05;
    const at = t + DISPLAY_DELAY;
    const actors: Actor[] = [];
    for (const side of SIDES) {
      const v = views[side];
      const live = [...vision.hands.values()].find((h) => h.side === side) ?? null;
      if (live?.id !== v.live?.id && live) v.rig.reset();
      v.live = live;
      if (live) this.follow(v, live, at, dt);
      const f = v.features;
      v.suit.update(
        {
          present: !!live,
          worn: settings.worn && mode !== 'vision' && (mode !== 'elements' || !!useLab.getState().place),
          open: !!f && f.open && mode !== 'elements',
          facing: v.facing,
          approach: live ? live.estimate.approach : 0,
          curl: f ? (f.curl[1]! + f.curl[2]! + f.curl[3]! + f.curl[4]!) / 4 : 0,
        },
        dt,
        (event) => this.onEvent(event, side),
      );
      v.fade = clamp(v.fade + (live ? dt / 130 : -dt / 220));
      if (v.fade > 0) {
        actors.push({
          rig: v.rig,
          assembly: v.suit.assembly * (0.55 + 0.45 * v.fade) * (v.fade > 0.02 ? 1 : 0),
          power: v.suit.power,
          shot: v.suit.shot,
          image: live && mode === 'suit' ? live.seen.image : null,
        });
      }
    }
    stage.head = settings.parallax ? (vision.face?.head ?? null) : null;
    this.lab.away = compact;
    this.lab.draw(dt, views);
    stage.ground = mode !== 'elements' || !!useLab.getState().place;
    this.light(dt);
    this.compose(dt);
    this.air.glide(at);
    stage.draw(t, dt, actors, this.dress(t, dt));
    if (this.bar) this.bar.style.transform = `scaleX(${this.hold.progress.toFixed(3)})`;

    if (this.control.armed && this.control.pointer.active) {
      const { x, y } = this.control.pointer.read(at);
      toHost({ type: 'move', x, y, grip: this.control.grip, hold: this.hold.progress });
    }
    if (hosted && t - this.lastBeat > 150) {
      this.lastBeat = t;
      toHost({ type: 'beat', hands: vision.hands.size });
    }
    this.onDraw();
    this.cost = now() - t;
    vision.meters.render.push(this.cost, t);
    const quality = this.pace.tick(t, camera === 'live' && document.visibilityState === 'visible');
    if (quality !== null) stage.applyQuality(quality);
    this.journal.tick(t);
  };

  /** Moves the suit with the body, in the moment that the camera picture on screen shows. */
  private dress(t: number, dt: number): BodyActor | null {
    const { vision, stage, views } = this;
    const { rig, suit } = this.body;
    const { suited, settings, camera } = get();
    const { latest, face, body } = vision;
    if (camera !== 'live') {
      rig.reset();
      suit.update(suited, false, dt, (event) => this.onEvent(event, null));
      return null;
    }
    const lens = {
      tan: Math.tan((vision.view * Math.PI) / 360),
      aspect: latest ? latest.width / latest.height : 16 / 9,
    };
    if (face && face.time !== this.faceTime) rig.seeFace(face, lens);
    if (body && body.time !== this.bodyTime) rig.seeBody(body, lens);
    this.faceTime = face?.time ?? 0;
    this.bodyTime = body?.time ?? 0;
    if (suit.assembly === 0 && !suited) return null;
    for (const side of SIDES) this.lift(views[side], dt);
    const wrist = (v: HandView) => (v.live ? v.rig.kin.joints : null);
    const wrists: Wrists = [wrist(views.right), wrist(views.left)];
    rig.update(t - this.delay, dt, wrists);
    suit.update(suited && settings.worn, rig.anybody, dt, (event) => this.onEvent(event, null));
    const hidden = stage.view === 'vision' || showing() === 'elements' || !rig.anybody;
    if (hidden || suit.assembly === 0) return null;
    return { rig, assembly: suit.assembly, power: suit.power, eyes: suit.eyes };
  }

  /** A hand on the body lies on the armour, not in it: measured a little too far away, it comes closer. */
  private lift(v: HandView, dt: number) {
    if (!v.live) {
      v.near = 1;
      return;
    }
    v.near += (this.body.rig.room(v.rig.kin.joints) - v.near) * (1 - Math.exp(-dt / 90));
    if (v.near < 0.999) v.rig.approach(v.near);
  }

  /** The light of the helmet stays on the face, or in the middle while there is none. */
  private light(dt: number) {
    const { spot } = this.stage;
    const { face, layout } = this.visor;
    const on = face.presence;
    const e = 1 - Math.exp(-dt / 200);
    const to = on > 0 ? face.spot : { x: 0.5, y: 0.45 };
    const size = on > 0 ? clamp(((face.box.y1 - face.box.y0) / layout.h) * 0.92, 0.26, 0.8) : 0.5;
    spot.x += (to.x - spot.x) * e * 2;
    spot.y += (to.y - spot.y) * e * 2;
    spot.size += (size - spot.size) * e;
    spot.strength += ((on > 0 ? 1 : 0.55) - spot.strength) * e;
  }

  /** The small window shows a part of the camera image. It follows the hand, as if someone turned the camera. */
  private compose(dt: number) {
    const { stage, views } = this;
    let to = 0.5;
    if (get().compact) {
      const at = SIDES.flatMap((s) => {
        const image = views[s].live?.seen.image;
        return image ? [(image[0]! + image[27]!) / 2] : [];
      });
      // With two hands it stays with the one it already shows.
      at.sort((a, b) => Math.abs(a - stage.focus) - Math.abs(b - stage.focus));
      to = at[0] ?? stage.focus;
    }
    stage.focus += (to - stage.focus) * (1 - Math.exp(-dt / 320));
  }

  private follow(v: HandView, live: LiveHand, at: number, dt: number) {
    const { seen } = live;
    const mode = showing();
    // The vision view shows exactly what was measured, on the frame it was measured in.
    const guess = Math.min(at + CAMERA_DELAY, live.time + HORIZON);
    this.ahead += (guess - live.time - this.ahead) * 0.05;
    const time = mode === 'vision' ? live.time : guess;
    const pose = live.estimate.read(time);
    const elbow = this.vision.arm(v.side, time, this.elbow) ? this.elbow : null;
    v.rig.update(pose, seen.shape, v.side === 'right' ? -1 : 1, elbow, dt, FIT);
    const { joints } = v.rig.kin;
    v.features = seen.features;
    v.sign = seen.sign;
    v.distance = Math.hypot(joints[27]!, joints[28]!, joints[29]!);
    v.pinch = Math.max(0, dist3(joints, 4, joints, 8) - FINGERTIP);
    const c = v.rig.lens;
    const n = Math.hypot(c[0]!, c[1]!, c[2]!) || 1;
    v.facing = -(v.rig.facing[0]! * c[0]! + v.rig.facing[1]! * c[1]! + v.rig.facing[2]! * c[2]!) / n;
  }
}
