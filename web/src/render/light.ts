// A photographer's light rig. Long strips of light draw the shape of the plates into their lacquer.

import {
  BackSide,
  BoxGeometry,
  Color,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  SphereGeometry,
  type Vector3,
  type WebGLRenderer,
} from 'three';

export function studioLight(renderer: WebGLRenderer) {
  const room = new Scene();
  const dome = new Mesh(
    new SphereGeometry(12, 32, 16),
    new MeshBasicMaterial({ color: new Color(0.2, 0.21, 0.235), side: BackSide }),
  );
  room.add(dome);
  const box = new BoxGeometry(1, 1, 1);
  const panel = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    power: number,
    tint: [number, number, number] = [1, 1, 1],
  ) => {
    const m = new Mesh(
      box,
      new MeshBasicMaterial({ color: new Color(tint[0] * power, tint[1] * power, tint[2] * power) }),
    );
    m.position.set(x, y, z);
    m.scale.set(w, h, 0.05);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  // Camera looks along -z, so +z is behind the viewer: that is where the light on visible surfaces comes from.
  panel(-3.4, 5.6, 3.4, 4.6, 2.8, 15, [1, 0.97, 0.93]);
  panel(6.2, 1.6, 2.2, 0.9, 7, 13, [0.9, 0.96, 1]);
  panel(-6.6, -0.4, 1.0, 0.6, 6.4, 10, [0.86, 0.94, 1]);
  panel(1.6, 6.6, -2.6, 6, 1.1, 9, [0.92, 0.96, 1]);
  panel(2.4, -5.8, 2.6, 5, 1.2, 2.6, [1, 0.9, 0.8]);
  panel(1.2, 1.0, 7.4, 3.2, 1.6, 2.4);
  panel(-5.2, 2.4, -5.0, 0.8, 4, 8, [0.8, 0.92, 1]);
  const generator = new PMREMGenerator(renderer);
  const made = generator.fromScene(room, 0.012, 0.1, 40);
  generator.dispose();
  room.traverse((o) => {
    if (o instanceof Mesh) {
      o.geometry.dispose();
      (o.material as MeshBasicMaterial).dispose();
    }
  });
  return made.texture;
}

/** One lamp with sharp shadows between the plates. */
export function keyLight() {
  const key = new DirectionalLight(new Color(1, 0.965, 0.92), 2.4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.0006;
  key.shadow.radius = 3;
  const c = key.shadow.camera;
  c.near = 0.05;
  c.far = 2;
  return key;
}

/** Points the lamp at the hands and fits its shadow map around them. */
export function aim(key: DirectionalLight, centre: Vector3, reach: number, from: Vector3) {
  key.target.position.copy(centre);
  key.position.copy(centre).addScaledVector(from, 1);
  key.target.updateMatrixWorld();
  const c = key.shadow.camera;
  if (Math.abs(c.right - reach) > 0.02) {
    c.left = c.bottom = -reach;
    c.right = c.top = reach;
    c.updateProjectionMatrix();
  }
}
