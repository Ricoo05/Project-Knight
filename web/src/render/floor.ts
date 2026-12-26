// The space in front of the camera, drawn to scale: a floor with a line every 10 cm and a plumb line under each hand.

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Group,
  LineSegments,
  ShaderMaterial,
} from 'three';
import type { HandRig } from './rig.ts';

/** Height of the floor below the camera, and the distances that get a label, in metres. */
export const FLOOR = -0.23;
export const RULER = [0.3, 0.4, 0.5, 0.6, 0.8, 1] as const;
const NEAR = -0.24;
const FAR = -1.3;
const WIDE = 0.9;

export class Floor {
  readonly group = new Group();
  /** 0 to 1. */
  readonly alpha = { value: 0 };
  private readonly plumb: BufferGeometry;
  private readonly points = new Float32Array(2 * 7 * 2 * 3);
  private readonly shade = new Float32Array(2 * 7 * 2);

  constructor() {
    const lines: number[] = [];
    for (let z = NEAR - 0.06; z >= FAR - 1e-6; z -= 0.1) lines.push(-WIDE, FLOOR, z, WIDE, FLOOR, z);
    for (let x = -WIDE; x <= WIDE + 1e-6; x += 0.1) lines.push(x, FLOOR, NEAR, x, FLOOR, FAR);
    const grid = new BufferGeometry();
    // Short pieces, so that the fade is smooth along each line.
    const cut: number[] = [];
    for (let i = 0; i < lines.length; i += 6) {
      for (let k = 0; k < 16; k++) {
        for (const t of [k / 16, (k + 1) / 16])
          for (let a = 0; a < 3; a++) cut.push(lines[i + a]! + (lines[i + 3 + a]! - lines[i + a]!) * t);
      }
    }
    grid.setAttribute('position', new BufferAttribute(Float32Array.from(cut), 3));
    this.plumb = new BufferGeometry();
    this.plumb.setAttribute('position', new BufferAttribute(this.points, 3).setUsage(DynamicDrawUsage));
    this.plumb.setAttribute('shade', new BufferAttribute(this.shade, 1).setUsage(DynamicDrawUsage));
    this.group.add(
      new LineSegments(grid, this.material(false)),
      new LineSegments(this.plumb, this.material(true)),
    );
    for (const o of this.group.children) o.frustumCulled = false;
    this.group.visible = false;
  }

  private material(plumb: boolean) {
    return new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: { uAlpha: this.alpha },
      vertexShader: /* glsl */ `
        ${plumb ? 'attribute float shade;' : ''}
        varying float vA;
        void main() {
          vec3 p = position;
          ${plumb ? 'vA = shade;' : `vA = .13 * smoothstep(.95, .1, abs(p.x)) * smoothstep(1.3, .5, -p.z) * smoothstep(.22, .4, -p.z);`}
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uAlpha; varying float vA;
        void main() { gl_FragColor = vec4(vec3(.80, .92, 1.) * vA * uAlpha, 0.); }`,
    });
  }

  update(rigs: readonly { rig: HandRig; alpha: number }[]) {
    const { points: p, shade } = this;
    shade.fill(0);
    let n = 0;
    const line = (
      ax: number,
      ay: number,
      az: number,
      a: number,
      bx: number,
      by: number,
      bz: number,
      b: number,
    ) => {
      p.set([ax, ay, az, bx, by, bz], n * 3);
      shade[n] = a;
      shade[n + 1] = b;
      n += 2;
    };
    for (const { rig, alpha } of rigs.slice(0, 2)) {
      const j = rig.kin.joints;
      const x = j[27]!;
      const y = j[28]!;
      const z = j[29]!;
      if (y < FLOOR + 0.02) continue;
      line(x, y - 0.04, z, 0, x, FLOOR, z, 0.75 * alpha);
      const r = 0.012;
      for (const [ax, az, bx, bz] of [
        [-r, 0, 0, -r],
        [0, -r, r, 0],
        [r, 0, 0, r],
        [0, r, -r, 0],
      ] as const)
        line(x + ax, FLOOR, z + az, 0.8 * alpha, x + bx, FLOOR, z + bz, 0.8 * alpha);
      line(x, FLOOR, z, 0.5 * alpha, x, FLOOR, NEAR, 0.05 * alpha);
    }
    this.plumb.attributes.position!.needsUpdate = true;
    this.plumb.attributes.shade!.needsUpdate = true;
  }
}
