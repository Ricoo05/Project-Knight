// Writes the outlines of eyes, brows, lips and face as index pairs, so the page does not need the whole vision library.
import { writeFileSync } from 'node:fs';
import { FaceLandmarker as F } from '@mediapipe/tasks-vision';

const flat = (c: { start: number; end: number }[]) => c.flatMap((e) => [e.start, e.end]);
const lines = flat([
  ...F.FACE_LANDMARKS_CONTOURS,
  ...F.FACE_LANDMARKS_LEFT_IRIS,
  ...F.FACE_LANDMARKS_RIGHT_IRIS,
]);
const mesh = flat(F.FACE_LANDMARKS_TESSELATION);
const seen = new Set<string>();
const once = (list: number[]) => {
  const out: number[] = [];
  for (let i = 0; i < list.length; i += 2) {
    const k = [list[i]!, list[i + 1]!].sort((a, b) => a - b).join();
    if (!seen.has(k)) out.push(list[i]!, list[i + 1]!);
    seen.add(k);
  }
  return out;
};
writeFileSync(
  'src/visor/face-lines.ts',
  `// Made by tools/face-lines.ts from the connections published with MediaPipe (Apache-2.0).\n// Pairs of landmark numbers.\n\n// biome-ignore format: data\nexport const FACE_OUTLINE = [${once(lines)}];\n\n// biome-ignore format: data\nexport const FACE_MESH = [${once(mesh)}];\n`,
);
console.log(lines.length / 2, mesh.length / 2);
