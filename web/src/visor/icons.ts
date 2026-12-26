// Signs for the dials of the visor, as lines on a 24 by 24 grid.

const S = (points: string) => points.split(' ').map(Number);

const arc = (x: number, y: number, r: number, from: number, to: number, steps = 14, squash = 1, turn = 0) => {
  const out: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r * squash;
    const t = (turn * Math.PI) / 180;
    out.push(x + px * Math.cos(t) - py * Math.sin(t), y + px * Math.sin(t) + py * Math.cos(t));
  }
  return out;
};

const MIC = [
  arc(12, 7, 3, 180, 360),
  S('9 7 9 11'),
  S('15 7 15 11'),
  arc(12, 11, 3, 0, 180),
  arc(12, 11.5, 6.2, 0, 180),
  S('12 17.7 12 21'),
];
const CAMERA = [S('2.5 7 15 7 15 17 2.5 17 2.5 7'), S('15 11 21.5 7.8 21.5 16.2 15 13')];
const SLASH = S('4 3.5 20 20.5');

export const ICONS = {
  helm: [
    [...arc(12, 8.4, 8.6, 200, 340, 12, 0.72), 21.4, 15.2, 12, 26, 2.6, 15.2, 3.92, 6.28],
    S('5 9.8 10.8 10.7 10.8 13.2 5 12.3 5 9.8'),
    S('19 9.8 13.2 10.7 13.2 13.2 19 12.3 19 9.8'),
    S('12 16.4 12 23'),
  ],
  suit: [
    // An open hand with the light in its palm.
    S(
      '7.6 21 7.6 17.4 3.6 12.6 5 11.2 7.8 13.4 7.8 5.6 9.7 5.6 10.1 10.6 10.6 3.6 12.6 3.6 12.9 10.6 13.9 4.6 15.7 5 15.5 11.4 17 7.6 18.6 8.2 17.6 14.6 16.4 17.6 16.4 21',
    ),
    arc(12.6, 15, 1.9, 0, 360),
  ],
  hologram: [
    S('12 2.8 20 7.4 20 16.6 12 21.2 4 16.6 4 7.4 12 2.8'),
    S('4 7.4 12 12 20 7.4'),
    S('12 12 12 21.2'),
  ],
  vision: [
    [...arc(12, 18.6, 11.6, 214, 326), ...arc(12, 5.4, 11.6, 34, 146)],
    arc(12, 12, 3.1, 0, 360),
    arc(12, 12, 0.9, 0, 360, 8),
  ],
  elements: [
    arc(12, 12, 10, 0, 360, 26, 0.36, 0),
    arc(12, 12, 10, 0, 360, 26, 0.36, 60),
    arc(12, 12, 10, 0, 360, 26, 0.36, 120),
    arc(12, 12, 1.4, 0, 360, 8),
  ],
  mic: MIC,
  'mic-off': [...MIC, SLASH],
  camera: CAMERA,
  'camera-off': [...CAMERA, SLASH],
  help: [arc(12, 9, 3.6, 180, 395, 14), S('14.9 11.1 12 13.6 12 15.6'), arc(12, 18.6, 0.7, 0, 360, 6)],
  settings: [
    S('3 7.5 11.6 7.5'),
    arc(14.2, 7.5, 2.6, 0, 360),
    S('16.8 7.5 21 7.5'),
    S('3 16.5 7.2 16.5'),
    arc(9.8, 16.5, 2.6, 0, 360),
    S('12.4 16.5 21 16.5'),
  ],
  mini: [S('3 5 21 5 21 19 3 19 3 5'), S('12.5 12 18.5 12 18.5 16.5 12.5 16.5 12.5 12')],
} satisfies Record<string, number[][]>;

export type Icon = keyof typeof ICONS;
