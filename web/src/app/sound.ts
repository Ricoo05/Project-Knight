// Every sound is synthesised here: no recordings, no files.

type Voice = (c: BaseAudioContext, out: AudioNode, t: number) => void;

function noise(c: BaseAudioContext, seconds: number) {
  const b = c.createBuffer(1, Math.ceil(c.sampleRate * seconds), c.sampleRate);
  const d = b.getChannelData(0);
  let seed = 7;
  for (let i = 0; i < d.length; i++) {
    seed = (seed * 16807) % 2147483647;
    d[i] = (seed / 2147483647) * 2 - 1;
  }
  const s = c.createBufferSource();
  s.buffer = b;
  return s;
}

function gain(c: BaseAudioContext, out: AudioNode, points: [number, number][], t: number) {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  for (const [at, v] of points) g.gain.exponentialRampToValueAtTime(Math.max(0.0001, v), t + at);
  g.connect(out);
  return g;
}

function filter(
  c: BaseAudioContext,
  out: AudioNode,
  type: BiquadFilterType,
  from: number,
  to: number,
  q: number,
  t: number,
  d: number,
) {
  const f = c.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + d);
  f.connect(out);
  return f;
}

function tone(
  c: BaseAudioContext,
  out: AudioNode,
  type: OscillatorType,
  from: number,
  to: number,
  t: number,
  d: number,
) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + d);
  o.connect(out);
  o.start(t);
  o.stop(t + d + 0.05);
}

/** A plate locking into place. */
const latch =
  (pitch: number, loud: number): Voice =>
  (c, out, t) => {
    const n = noise(c, 0.05);
    n.connect(
      filter(
        c,
        gain(
          c,
          out,
          [
            [0.002, 0.5 * loud],
            [0.045, 0.001],
          ],
          t,
        ),
        'bandpass',
        2600 * pitch,
        1500 * pitch,
        2.4,
        t,
        0.04,
      ),
    );
    n.start(t);
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.002, 0.24 * loud],
          [0.07, 0.001],
        ],
        t,
      ),
      'triangle',
      420 * pitch,
      160 * pitch,
      t,
      0.06,
    );
  };

/** A small motor. */
const servo =
  (d: number, from: number, to: number, loud: number): Voice =>
  (c, out, t) => {
    const g = gain(
      c,
      out,
      [
        [d * 0.15, 0.05 * loud],
        [d * 0.8, 0.045 * loud],
        [d, 0.001],
      ],
      t,
    );
    const f = filter(c, g, 'bandpass', from * 5, to * 5, 1.6, t, d);
    tone(c, f, 'sawtooth', from, to, t, d);
    tone(c, f, 'square', from * 2.01, to * 2.01, t, d);
  };

const SOUNDS = {
  assemble: (c, out, t) => {
    servo(1.5, 95, 240, 1)(c, out, t);
    servo(0.6, 180, 330, 0.7)(c, out, t + 1.05);
    for (let i = 0; i < 15; i++)
      latch(0.75 + ((i * 7) % 5) * 0.13, 0.35 + (i / 15) * 0.4)(
        c,
        out,
        t + 0.22 + i * 0.098 + ((i * 13) % 7) * 0.006,
      );
  },
  complete: (c, out, t) => {
    latch(0.6, 1)(c, out, t);
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.02, 0.09],
          [0.5, 0.001],
        ],
        t,
      ),
      'sine',
      330,
      660,
      t,
      0.4,
    );
  },
  dress: (c, out, t) => {
    // Plates close from the arms to the legs, over a motor that climbs.
    servo(1.7, 70, 150, 1.1)(c, out, t);
    servo(1.6, 95, 210, 0.9)(c, out, t + 1.4);
    servo(1.0, 160, 300, 0.7)(c, out, t + 2.8);
    for (let i = 0; i < 34; i++)
      latch(0.5 + ((i * 7) % 5) * 0.11 + i * 0.006, 0.26 + ((i * 3) % 4) * 0.07)(
        c,
        out,
        t + 0.25 + i * 0.108 + ((i * 13) % 7) * 0.009,
      );
  },
  seal: (c, out, t) => {
    // The visor shuts, then the light comes on.
    latch(0.42, 1.3)(c, out, t);
    latch(0.6, 0.8)(c, out, t + 0.05);
    const g = gain(
      c,
      out,
      [
        [0.3, 0.07],
        [1.1, 0.001],
      ],
      t + 0.12,
    );
    tone(c, g, 'sine', 90, 220, t + 0.12, 0.9);
    tone(c, g, 'sine', 330, 495, t + 0.12, 0.9);
  },
  undress: (c, out, t) => {
    servo(1.3, 280, 80, 1)(c, out, t);
    for (let i = 0; i < 14; i++) latch(1.1 - i * 0.04, 0.35)(c, out, t + i * 0.085);
  },
  release: (c, out, t) => {
    servo(0.7, 260, 90, 1)(c, out, t);
    for (let i = 0; i < 7; i++) latch(1.1 - i * 0.06, 0.4)(c, out, t + i * 0.075);
  },
  charge: (c, out, t) => {
    const g = gain(
      c,
      out,
      [
        [0.45, 0.075],
        [0.62, 0.001],
      ],
      t,
    );
    tone(c, g, 'sine', 210, 840, t, 0.55);
    tone(c, g, 'sine', 317, 1268, t, 0.55);
  },
  charged: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.004, 0.08],
          [0.16, 0.001],
        ],
        t,
      ),
      'sine',
      1320,
      1320,
      t,
      0.15,
    );
  },
  fire: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.004, 0.9],
          [0.5, 0.001],
        ],
        t,
      ),
      'sine',
      190,
      34,
      t,
      0.45,
    );
    const n = noise(c, 0.7);
    n.connect(
      filter(
        c,
        gain(
          c,
          out,
          [
            [0.004, 0.6],
            [0.09, 0.22],
            [0.6, 0.001],
          ],
          t,
        ),
        'lowpass',
        7200,
        180,
        0.8,
        t,
        0.5,
      ),
    );
    n.start(t);
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.002, 0.16],
          [0.16, 0.001],
        ],
        t,
      ),
      'sawtooth',
      2400,
      210,
      t,
      0.15,
    );
  },
  finish: (c, out, t) => {
    for (let i = 0; i < 9; i++) latch(0.9 + (i % 3) * 0.12, 0.3)(c, out, t + i * 0.085);
    servo(0.85, 140, 210, 0.6)(c, out, t);
  },
  press: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.002, 0.11],
          [0.05, 0.001],
        ],
        t,
      ),
      'sine',
      1500,
      980,
      t,
      0.045,
    );
  },
  armed: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.01, 0.12],
          [0.2, 0.001],
        ],
        t,
      ),
      'triangle',
      440,
      440,
      t,
      0.18,
    );
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.01, 0.13],
          [0.34, 0.001],
        ],
        t + 0.11,
      ),
      'triangle',
      660,
      660,
      t + 0.11,
      0.3,
    );
  },
  released: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.01, 0.11],
          [0.2, 0.001],
        ],
        t,
      ),
      'triangle',
      590,
      590,
      t,
      0.18,
    );
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.01, 0.11],
          [0.34, 0.001],
        ],
        t + 0.11,
      ),
      'triangle',
      393,
      393,
      t + 0.11,
      0.3,
    );
  },
  mode: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.006, 0.05],
          [0.13, 0.001],
        ],
        t,
      ),
      'sine',
      740,
      990,
      t,
      0.1,
    );
  },
  hear: (c, out, t) => {
    tone(
      c,
      gain(
        c,
        out,
        [
          [0.008, 0.07],
          [0.12, 0.001],
        ],
        t,
      ),
      'sine',
      880,
      1175,
      t,
      0.09,
    );
  },
} satisfies Record<string, Voice>;

export type SoundName = keyof typeof SOUNDS;

export class Sound {
  readonly context = new AudioContext({ latencyHint: 'interactive' });
  readonly effects: GainNode;
  readonly speech: GainNode;
  /** What is being said, for the waveform. */
  readonly analyser: AnalyserNode;
  enabled = true;
  private level = 0.7;

  constructor() {
    const c = this.context;
    const end = c.createDynamicsCompressor();
    end.threshold.value = -14;
    end.ratio.value = 5;
    end.connect(c.destination);
    this.effects = c.createGain();
    this.speech = c.createGain();
    this.analyser = c.createAnalyser();
    this.analyser.fftSize = 512;
    this.analyser.smoothingTimeConstant = 0.6;
    // The speaker sounds close and clear, in a small hard room, like a voice that belongs to the machine.
    const low = c.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 95;
    const clear = c.createBiquadFilter();
    clear.type = 'peaking';
    clear.frequency.value = 2900;
    clear.Q.value = 0.8;
    clear.gain.value = 3.5;
    this.speech.connect(low);
    low.connect(clear);
    clear.connect(this.analyser);
    this.analyser.connect(end);
    this.effects.connect(end);

    // A short room, so that effects do not sound pasted on.
    const room = c.createConvolver();
    const impulse = c.createBuffer(2, c.sampleRate * 0.5, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = impulse.getChannelData(ch);
      let seed = 31 + ch * 17;
      for (let i = 0; i < d.length; i++) {
        seed = (seed * 16807) % 2147483647;
        d[i] = ((seed / 2147483647) * 2 - 1) * (1 - i / d.length) ** 5;
      }
    }
    room.buffer = impulse;
    const wet = c.createGain();
    wet.gain.value = 0.16;
    this.effects.connect(room);
    room.connect(wet);
    wet.connect(end);
    const near = c.createGain();
    near.gain.value = 0.32;
    clear.connect(near);
    near.connect(room);
    this.volume = this.level;
  }

  set volume(v: number) {
    this.level = v;
    this.effects.gain.value = v * 0.6;
    this.speech.gain.value = v * 1.25;
  }

  play(name: SoundName) {
    if (!this.enabled || this.context.state !== 'running') return;
    SOUNDS[name](this.context, this.effects, this.context.currentTime + 0.005);
  }

  /** Effects step back while Knight talks. */
  duck(on: boolean) {
    const g = this.effects.gain;
    g.setTargetAtTime(on ? this.level * 0.2 : this.level * 0.6, this.context.currentTime, 0.08);
  }
}
