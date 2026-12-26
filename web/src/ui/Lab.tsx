import type { ReactNode } from 'react';
import { type Tint, useLab } from '../lab/lab.ts';
import {
  ELEMENTS,
  type Element,
  molecule,
  nuclearRadius,
  PARTICLES,
  pitch,
  quarks,
  subshells,
} from '../lab/matter.ts';
import type { Place } from '../lab/model.ts';
import { useApp } from './App.tsx';

const TINTS: { id: NonNullable<Tint>; name: string; unit: string }[] = [
  { id: 'negative', name: 'Electronegativity', unit: '' },
  { id: 'radius', name: 'Atomic radius', unit: ' pm' },
  { id: 'ionization', name: 'Ionization energy', unit: ' eV' },
  { id: 'melt', name: 'Melting point', unit: ' K' },
];
const RANGE = Object.fromEntries(
  TINTS.map(({ id }) => {
    const all = ELEMENTS.map((e) => e[id]).filter((v) => v !== null);
    return [id, [Math.min(...all), Math.max(...all)] as const];
  }),
) as Record<NonNullable<Tint>, readonly [number, number]>;

const number = (v: number) =>
  v.toLocaleString('en-GB', { maximumFractionDigits: v < 100 ? 2 : 0 }).replaceAll(',', '\u202f');
const celsius = (k: number) => `${number(Math.round(k - 273.15)).replace('-', '−')} °C`;

export function LabView() {
  const open = useLab((s) => !!s.place);
  return open ? <Detail /> : <Table />;
}

function Table() {
  return (
    <main className="table" aria-label="Periodic table">
      <Card />
      {ELEMENTS.map((e) => (
        <Cell key={e.z} e={e} />
      ))}
      <span className="series" style={{ gridArea: '6 / 3' }}>
        57 to 71
      </span>
      <span className="series" style={{ gridArea: '7 / 3' }}>
        89 to 103
      </span>
    </main>
  );
}

function Cell({ e }: { e: Element }) {
  const app = useApp();
  const aimed = useLab((s) => s.z === e.z);
  const kin = useLab((s) => ELEMENTS[s.z - 1]!.family === e.family);
  const tint = useLab((s) => s.tint);
  const value = tint && e[tint];
  const [low, high] = tint ? RANGE[tint] : [0, 1];
  return (
    <button
      type="button"
      className="cell"
      data-air
      data-dwell="1000"
      data-z={e.z}
      data-aimed={aimed || undefined}
      data-kin={(kin && !tint) || undefined}
      data-blank={(tint && value === null) || undefined}
      style={
        {
          gridArea: `${e.y > 7 ? e.y + 1 : e.y} / ${e.x}`,
          '--t': value ? (value - low) / (high - low) : 0,
        } as React.CSSProperties
      }
      onPointerEnter={() => app.lab.aim(e.z)}
      onFocus={() => app.lab.aim(e.z)}
      onClick={() => app.lab.open(e.z)}
      aria-label={e.name}
    >
      <small>{e.z}</small>
      <strong>{e.symbol}</strong>
      <span>{tint ? (value === null ? '' : number(value)) : e.name}</span>
    </button>
  );
}

function Card() {
  const e = useLab((s) => ELEMENTS[s.z - 1]!);
  const tint = useLab((s) => s.tint);
  const t = TINTS.find((x) => x.id === tint);
  return (
    <div className="card">
      <div className="card-name">
        <b>{e.symbol}</b>
        <div>
          <h1>{e.name}</h1>
          <p>
            {e.family}, {e.expected ? 'probably a ' : ''}
            {e.state}
          </p>
          <p>{e.discovered === 'Ancient' ? 'Known since antiquity' : `Discovered in ${e.discovered}`}</p>
        </div>
      </div>
      <div className="tints">
        <span>Shade by</span>
        {TINTS.map((x) => (
          <button
            key={x.id}
            type="button"
            data-air
            aria-pressed={tint === x.id}
            onClick={() => useLab.setState({ tint: tint === x.id ? null : x.id })}
          >
            {x.name}
          </button>
        ))}
        {t && (
          <div className="scale">
            <i />
            <span>{number(RANGE[t.id][0]) + t.unit}</span>
            <span>{number(RANGE[t.id][1]) + t.unit}</span>
          </div>
        )}
      </div>
    </div>
  );
}

const Facts = ({ rows }: { rows: [string, ReactNode][] }) => (
  <dl>
    {rows
      .filter(([, v]) => v !== null && v !== '')
      .map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
  </dl>
);

function Open({ place, name, note }: { place: Place; name: string; note?: string }) {
  const app = useApp();
  return (
    <button type="button" className="open" data-air onClick={() => app.lab.go(place)}>
      {name}
      {note && <small>{note}</small>}
    </button>
  );
}

const nameOf = ({ z, kind, index }: Place) => {
  const e = ELEMENTS[z - 1]!;
  if (kind === 'atom') return e.name;
  if (kind === 'nucleus') return 'Nucleus';
  if (kind === 'molecule') return molecule(e.symbol)!.name;
  if (kind === 'orbital') return `Orbital ${subshells(e)[index]!.label}`;
  return PARTICLES[kind].name;
};

function Detail() {
  const app = useApp();
  const place = useLab((s) => s.place)!;
  const trail = useLab((s) => s.trail);
  const quiet = useLab((s) => s.quiet);
  const frozen = useLab((s) => s.frozen);
  const e = ELEMENTS[place.z - 1]!;
  const { lab } = app;
  const { title, under, facts, text, parts } = describe(place, e);
  const count = lab.count(place);
  return (
    <>
      {!quiet && (
        <>
          <i className="shade" />
          <i className="shade right" />
        </>
      )}
      <nav className="path" aria-label="Where you are">
        <button type="button" data-air onClick={() => lab.table()}>
          Table
        </button>
        {trail.slice(-3).map((p, i, all) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the place in the path is what identifies a step
          <button key={i} type="button" data-air onClick={() => lab.back(all.length - i)}>
            {nameOf(p)}
          </button>
        ))}
        <span>{nameOf(place)}</span>
      </nav>
      <div className="lab-tools">
        <button
          type="button"
          data-air
          aria-pressed={frozen}
          onClick={() => useLab.setState({ frozen: !frozen })}
        >
          Freeze
        </button>
        <button
          type="button"
          data-air
          aria-pressed={quiet}
          onClick={() => useLab.setState({ quiet: !quiet })}
        >
          Model only
        </button>
      </div>
      {!quiet && (
        <>
          <section className="facts" key={`${place.z}${place.kind}`}>
            <b data-long={title.length > 4 || undefined}>{title}</b>
            <h1>{nameOf(place)}</h1>
            <p>{under}</p>
            <Facts rows={facts} />
          </section>
          <section className="story" key={`s${place.z}${place.kind}`}>
            {count > 1 && (
              <div className="stepper">
                <button type="button" data-air aria-label="Previous" onClick={() => lab.step(-1)}>
                  ‹
                </button>
                <output>
                  {place.index + 1} of {count}
                </output>
                <button type="button" data-air aria-label="Next" onClick={() => lab.step(1)}>
                  ›
                </button>
              </div>
            )}
            {text.map((t) => (
              <p key={t}>{t}</p>
            ))}
            {parts}
          </section>
        </>
      )}
    </>
  );
}

function describe(
  place: Place,
  e: Element,
): { title: string; under: string; facts: [string, ReactNode][]; text: string[]; parts: ReactNode } {
  const { z, kind, index } = place;
  const neutrons = e.mass - e.z;
  const at = (k: Place['kind'], i = 0): Place => ({ z, kind: k, index: i });
  if (kind === 'atom') {
    const m = molecule(e.symbol);
    const mm = pitch(e);
    return {
      title: e.symbol,
      under: `${e.family}, ${e.expected ? 'probably a ' : ''}${e.state}`,
      facts: [
        ['Atomic number', e.z],
        ['Atomic weight', e.weight],
        ['Electrons per shell', e.shells.join('  ')],
        ['Configuration', e.config],
        ['Atomic radius', e.radius && `${e.radius} pm`],
        ['Ionization energy', e.ionization && `${e.ionization} eV`],
        ['Electronegativity', e.negative],
        ['Electron affinity', e.affinity && `${e.affinity} eV`],
        ['Oxidation states', e.oxidation.replaceAll('-', '−')],
        ['Melts at', e.melt && celsius(e.melt)],
        ['Boils at', e.boil && celsius(e.boil)],
      ],
      text: [
        mm
          ? `Real atoms are almost empty. If this one were as wide as a football pitch is long, its nucleus would measure ${mm.toFixed(1)} mm.`
          : 'Real atoms are almost empty. The nucleus is drawn tens of thousands of times too large here, or you would not see it.',
        'The rings show how many electrons each shell holds. They are not real paths.',
      ],
      parts: (
        <div className="opens">
          <Open place={at('nucleus')} name="Nucleus" note={`${e.z} protons, ${neutrons} neutrons`} />
          <Open
            place={at('orbital', subshells(e).length - 1)}
            name="Orbitals"
            note="Where the electrons really are"
          />
          {m && <Open place={at('molecule')} name={m.name} note={m.formula} />}
        </div>
      ),
    };
  }
  if (kind === 'nucleus') {
    return {
      title: `${e.symbol}-${e.mass}`,
      under: `Nucleus of ${e.name.toLowerCase()}`,
      facts: [
        ['Protons', e.z],
        ['Neutrons', neutrons],
        ['Neutrons per proton', (neutrons / e.z).toFixed(2)],
        ['Charge', `+${e.z} e`],
        ['Radius', `about ${nuclearRadius(e.mass).toFixed(1)} fm`],
      ],
      text: [
        'Protons push each other away. The strong force holds them together, but only over the distance of a neighbour or two. Heavy nuclei need extra neutrons as glue.',
        'Pinch with both hands and pull. The nucleus comes apart, and you can reach every single particle.',
      ],
      parts: (
        <div className="opens">
          <Open place={at('proton')} name="Proton" note={`${e.z} of them`} />
          {neutrons > 0 && <Open place={at('neutron')} name="Neutron" note={`${neutrons} of them`} />}
        </div>
      ),
    };
  }
  if (kind === 'molecule') {
    const m = molecule(e.symbol)!;
    const kinds = [...new Set(m.atoms.map((a) => a.symbol))];
    return {
      title: m.formula,
      under: 'Balls and sticks. Real atoms overlap.',
      facts: kinds.map((s) => [
        ELEMENTS.find((x) => x.symbol === s)!.name,
        `× ${m.atoms.filter((a) => a.symbol === s).length}`,
      ]),
      text: [m.text],
      parts: (
        <div className="opens">
          {kinds.map((s) => {
            const x = ELEMENTS.find((o) => o.symbol === s)!;
            return (
              <Open key={s} place={{ z: x.z, kind: 'atom', index: 0 }} name={x.name} note="Open this atom" />
            );
          })}
        </div>
      ),
    };
  }
  if (kind === 'orbital') {
    const o = subshells(e)[index]!;
    return {
      title: o.label,
      under: `${o.count} of ${2 * (2 * o.l + 1)} places taken in ${e.name.toLowerCase()}`,
      facts: [
        ['Shell n', o.n],
        ['Shape l', o.l],
        ['Rings without electrons', o.n - o.l - 1],
        ['Planes or cones without', o.l],
      ],
      text: [
        'Every dot is a place where the electron could be found. Dense clouds are likely places, and in the dark gaps it is never found.',
        'Blue and orange are the two signs of its wave. The shape is that of a single electron, one of several directions, scaled to fit your hands.',
      ],
      parts: (
        <div className="opens">
          <Open place={at('electron')} name="Electron" />
        </div>
      ),
    };
  }
  const p = PARTICLES[kind];
  const inside = kind === 'proton' || kind === 'neutron' ? quarks(kind) : null;
  return {
    title: p.symbol,
    under: `${p.family}, part of ${e.name.toLowerCase()}`,
    facts: [
      ['Charge', p.charge],
      ['Spin', p.spin],
      ['Mass', p.energy],
    ],
    text: [
      p.text,
      ...(inside
        ? []
        : ['As far as anyone knows, it is not made of anything smaller. The glow is only a symbol.']),
    ],
    parts: inside && (
      <div className="opens">
        {inside.map((q, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: two quarks can be alike
          <Open key={`${q}${i}`} place={at(q, i)} name={PARTICLES[q].name} note={PARTICLES[q].charge} />
        ))}
        <Open place={at('gluon')} name="Gluon" note="The coils between them" />
      </div>
    ),
  };
}
