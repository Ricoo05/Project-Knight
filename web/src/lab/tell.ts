// Says in a sentence or two what is open in the lab.

import { ELEMENTS, PARTICLES, subshells } from './matter.ts';
import type { Place } from './model.ts';

const celsius = (k: number) => `${Math.round(k - 273.15).toLocaleString('en-GB')} °C`;

export function tellElement(z: number): string {
  const e = ELEMENTS[z - 1]!;
  const family = e.family.toLowerCase();
  const out = [`${e.name}. Number ${z}, ${/^[aeiou]/.test(family) ? 'an' : 'a'} ${family}.`];
  if (e.state === 'gas' && e.boil) out.push(`It is a gas above ${celsius(e.boil)}.`);
  else if (e.melt) out.push(`It melts at ${celsius(e.melt)}.`);
  if (/^\d{4}$/.test(e.discovered)) out.push(`Discovered in ${e.discovered}.`);
  else if (e.discovered === 'Ancient') out.push('Known since antiquity.');
  return out.join(' ');
}

export function tellPlace(place: Place): string {
  const e = ELEMENTS[place.z - 1]!;
  const { kind } = place;
  if (kind === 'atom') return tellElement(place.z);
  if (kind === 'nucleus')
    return `The nucleus of ${e.name.toLowerCase()}. ${e.z} protons and ${e.mass - e.z} neutrons.`;
  if (kind === 'orbital') {
    const s = subshells(e)[place.index]!;
    return `The ${s.label.split('').join(' ')} orbital, with ${s.count} electron${s.count === 1 ? '' : 's'}.`;
  }
  if (kind === 'molecule') return `A molecule that contains ${e.name.toLowerCase()}.`;
  return `${PARTICLES[kind].name}. ${PARTICLES[kind].text.split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.')}`;
}
