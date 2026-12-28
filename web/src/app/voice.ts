// The page's part of the voice: the microphone goes to the Knight app, answers come back and are played,
// and spoken commands change what the page shows. The app itself listens, understands and speaks.

import { fingers } from '../core/gestures.ts';
import { now } from '../core/time.ts';
import { type FromHost, fromHost, hosted, toHost } from '../host/bridge.ts';
import { useLab } from '../lab/lab.ts';
import { tellElement, tellPlace } from '../lab/tell.ts';
import type { FinishName } from '../render/finishes.ts';
import { BARS } from '../visor/visor.ts';
import microphone from '../workers/microphone.worklet.ts?worker&url';
import type { Knight } from './knight.ts';
import type { Sound } from './sound.ts';
import { caption, change, get, type Mode, notice, set, useKnight, type VoiceState } from './store.ts';

const RATE = 16000;

function toBase64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 4096) s += String.fromCharCode(...bytes.subarray(i, i + 4096));
  return btoa(s);
}

function toSound(context: AudioContext, pcm: string, rate: number) {
  const raw = atob(pcm);
  const buffer = context.createBuffer(1, Math.max(1, raw.length >> 1), rate);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < out.length; i++) {
    const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
    out[i] = (v > 32767 ? v - 65536 : v) / 32768;
  }
  return buffer;
}

/** Where the sound of the microphone goes: to the Knight app, and into a picture of it for the visor. */
async function makeEar() {
  // Nothing of this is ever played, so it needs no loudspeaker. Connecting to one stops the page for a moment.
  const context = new AudioContext({ sampleRate: RATE, sinkId: { type: 'none' } } as AudioContextOptions);
  await context.audioWorklet.addModule(microphone);
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  analyser.smoothingTimeConstant = 0.55;
  const node = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 0 });
  node.port.onmessage = ({ data }: MessageEvent<Int16Array>) => {
    if (get().voice !== 'loading') toHost({ type: 'audio', pcm: toBase64(new Uint8Array(data.buffer)) });
  };
  return { context, analyser, node };
}

export class VoiceLink {
  private readonly knight: Knight;
  private readonly sound: Sound;
  private readonly ear = hosted ? makeEar() : null;
  private mic: { stream: MediaStream; source: MediaStreamAudioSourceNode; analyser: AnalyserNode } | null =
    null;
  private opening = false;
  private readonly playing = new Set<AudioBufferSourceNode>();
  private free = 0;
  private readonly bins = new Uint8Array(256);

  constructor(knight: Knight, sound: Sound) {
    this.knight = knight;
    this.sound = sound;
    knight.onDraw = () => this.draw();
    fromHost((m) => this.receive(m));
    if (!hosted) return;
    useKnight.subscribe((s, old) => {
      const a = s.settings;
      const b = old.settings;
      if (a.voice !== b.voice) this.tell('voice', a.voice);
      if (a.sound !== b.sound) this.tell('sound', a.sound);
      if (a.address !== b.address) this.tell('address', a.address);
      if (a.voice !== b.voice || s.voice !== old.voice) void this.listen();
      if (s.mode !== old.mode) this.tellLab();
      if (s.suited !== old.suited) this.tell('suited', s.suited);
      if (s.voice === 'listening' && old.voice === 'idle') sound.play('hear');
    });
    useLab.subscribe((s, old) => {
      if (!s.place !== !old.place) this.tellLab();
    });
  }

  private tell(name: string, value: string | boolean) {
    toHost({ type: 'setting', name, value });
  }

  private tellLab() {
    this.tell('lab', get().mode === 'elements' && !!useLab.getState().place);
  }

  // -- the microphone ---------------------------------------------------------------------------------------------

  private wanted() {
    const { voice, settings } = get();
    return settings.voice && voice !== 'absent' && voice !== 'off';
  }

  /** Opens or closes the microphone. It opens while the voice is still loading, behind the loading screen. Later on,
   * with an answer playing, Windows would connect the loudspeaker anew to cancel its echo, and stop the picture. */
  private async listen() {
    if (!this.wanted()) {
      if (this.mic) {
        for (const t of this.mic.stream.getTracks()) t.stop();
        this.mic.source.disconnect();
        this.mic = null;
      }
      return;
    }
    if (this.mic || this.opening || !this.ear) return;
    this.opening = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        // The recogniser copes with noise better than with what is left after suppressing it.
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: false, autoGainControl: true },
      });
      const { context, analyser, node } = await this.ear;
      const source = context.createMediaStreamSource(stream);
      source.connect(analyser);
      source.connect(node);
      this.mic = { stream, source, analyser };
    } catch (e) {
      change({ voice: false }, true);
      const name = e instanceof DOMException ? e.name : '';
      notice(
        name === 'NotFoundError'
          ? 'No microphone found. Connect one, then press the microphone button.'
          : 'Knight cannot use the microphone. Allow it in Windows under Privacy & security, Microphone.',
        9000,
      );
    } finally {
      this.opening = false;
    }
    // Switched off again in the meantime.
    if (this.mic && !this.wanted()) void this.listen();
  }

  // -- answers ----------------------------------------------------------------------------------------------------

  private play(m: Extract<FromHost, { type: 'speech' }>) {
    const { context } = this.sound;
    const source = context.createBufferSource();
    source.buffer = toSound(context, m.pcm, m.rate);
    source.connect(this.sound.speech);
    const at = Math.max(context.currentTime + 0.02, this.free);
    this.free = at + source.buffer.duration + 0.11;
    this.playing.add(source);
    this.sound.duck(true);
    source.onended = () => {
      this.playing.delete(source);
      if (!m.last) return;
      this.sound.duck(false);
      toHost({ type: 'said', id: m.id });
    };
    source.start(at);
  }

  private hush() {
    for (const s of this.playing) {
      s.onended = null;
      s.stop();
    }
    this.playing.clear();
    this.free = 0;
    this.sound.duck(false);
  }

  /** How loud each part of the voice is, low notes first. The visor draws it. */
  private draw() {
    const { sound } = this.knight.visor;
    const { voice } = get();
    const source = voice === 'speaking' ? this.sound.analyser : this.mic?.analyser;
    if (source) source.getByteFrequencyData(this.bins);
    else this.bins.fill(0);
    const hertz = (source?.context.sampleRate ?? RATE) / 512;
    for (let i = 0; i < BARS; i++) {
      const from = Math.round((90 * 1.16 ** i) / hertz);
      const to = Math.max(from + 1, Math.round((90 * 1.16 ** (i + 1)) / hertz));
      let sum = 0;
      for (let k = from; k < to; k++) sum += this.bins[Math.min(k, 255)]!;
      sound[i] = Math.min(1, Math.max(0, sum / (to - from) / 255 - 0.12) * 1.25);
    }
  }

  // -- commands ---------------------------------------------------------------------------------------------------

  private receive(m: FromHost) {
    if (m.type === 'hello') {
      const { settings } = get();
      set((s) => ({ hosted: true, key: m.key, boot: { ...s.boot, voice: m.voice ? 'busy' : 'waiting' } }));
      this.tell('address', settings.address);
      this.tell('sound', settings.sound);
      this.tell('voice', settings.voice);
      this.tell('suited', get().suited);
    } else if (m.type === 'voice') {
      set((s) => ({
        voice: m.state as VoiceState,
        boot: {
          ...s.boot,
          voice: m.state === 'absent' ? 'waiting' : m.state === 'loading' ? 'busy' : 'done',
        },
      }));
    } else if (m.type === 'caption') caption(m.who, m.text, m.final);
    else if (m.type === 'speech') this.play(m);
    else if (m.type === 'hush') this.hush();
    else if (m.type === 'key') set({ key: m.present });
    else if (m.type === 'power') set({ power: { percent: m.percent, charging: m.charging } });
    else if (m.type === 'do') this.act(m.name, m.value, m.count ?? 1);
  }

  private act(name: string, value: string, count: number) {
    const { knight } = this;
    const { mode } = get();
    if (name === 'suit') {
      if (value === 'on') knight.suitUp();
      else knight.suitDown();
    } else if (name === 'finish') {
      if (value === 'next') knight.nextFinish();
      else change({ finish: value as FinishName, worn: true });
      if (mode === 'vision') set({ mode: 'suit' });
    } else if (name === 'fire') {
      if (mode === 'vision' || mode === 'elements') set({ mode: 'suit' });
      knight.fire();
    } else if (name === 'view') {
      if (value === 'elements') knight.lab.table();
      set({ mode: value as Mode, panel: null });
    } else if (name === 'panel') set({ panel: value === 'settings' || value === 'help' ? value : null });
    else if (name === 'camera') void knight.look(value === 'on');
    else if (name === 'control') knight.arm(value === 'on', 'voice');
    else if (name === 'voice') change({ voice: value === 'on' }, true);
    else if (name === 'address') change({ address: value });
    else if (name === 'element') {
      const found = knight.lab.find(value);
      if (!found) return;
      set({ mode: 'elements', panel: null });
      knight.lab.open(found.z);
      this.say(tellElement(found.z));
    } else if (name === 'lab') this.explore(value, count);
    else if (name === 'look') this.describe();
  }

  private say(text: string) {
    toHost({ type: 'say', text });
  }

  /** Moves around in what is open in the lab. */
  private explore(what: string, count: number) {
    const { lab } = this.knight;
    if (get().mode !== 'elements') set({ mode: 'elements', panel: null });
    const s = useLab.getState();
    if (what === 'freeze' || what === 'move') useLab.setState({ frozen: what === 'freeze' });
    else if (what === 'larger') lab.stretch(1.35 ** count);
    else if (what === 'smaller') lab.stretch(1.35 ** -count);
    else if (what === 'back') lab.back();
    else if (what === 'tell') this.say(s.place ? tellPlace(s.place) : tellElement(s.z));
    else if (what === 'next' || what === 'previous') {
      const by = what === 'next' ? 1 : -1;
      if (s.place && lab.count(s.place) > 1) {
        lab.step(by);
        if (s.place.kind === 'orbital') this.say(tellPlace(useLab.getState().place!));
      } else {
        const z = ((s.z - 1 + by + 118) % 118) + 1;
        lab.open(z);
        this.say(tellElement(z));
      }
    } else {
      const kind = { 'up quark': 'up', 'down quark': 'down' }[what] ?? what;
      if (kind === 'molecule' && !lab.has('molecule', s.z)) {
        this.say('I have no molecule for this element.');
        return;
      }
      lab.go({ z: s.z, kind: kind as 'nucleus', index: 0 });
      this.say(tellPlace(useLab.getState().place!));
    }
  }

  /** Answers what the camera shows right now. */
  private describe() {
    const { vision, views, pace } = this.knight;
    const hands = (['left', 'right'] as const)
      .map((side) => views[side])
      .filter((v) => v.live && v.features)
      .map((v) => ({
        side: v.side,
        sign: v.sign ?? '',
        fingers: fingers(v.features!),
        distance: v.distance,
      }));
    const objects = vision.objects && now() - vision.objects.time < 3000 ? vision.objects.items : [];
    toHost({
      type: 'scene',
      live: get().camera === 'live',
      face: !!vision.face?.head,
      hands,
      objects: objects.map((o) => o.name),
      fps: pace.rate,
      inference: vision.meters.hands.quantile(0.5),
    });
  }
}
