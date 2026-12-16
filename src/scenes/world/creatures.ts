import * as THREE from 'three';
import { mulberry32 } from '../../core/random';
import { disposeObject3D } from '../../render/dispose';
import { PieceCollector } from '../../render/meshUtil';
import { createPaintedMaterial } from '../../render/painted';
import type { RippleRings } from './ripples';

/** Simple V-wing butterfly/bird geometry (left & right wings meeting along Z). */
function createWingedGeometry(span: number, len: number): THREE.BufferGeometry {
  const pos = new Float32Array([
    // Left wing
    0, 0, -len * 0.5, -span, 0.08 * span, 0, 0, 0, len * 0.5,
    // Right wing
    0, 0, -len * 0.5, 0, 0, len * 0.5, span, 0.08 * span, 0,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

const BUTTERFLY_COLORS = [0xf5d76e, 0xe8a4c8, 0xb79ce8, 0x9cd2f0, 0xf7f1e1];

/** L2: Colourful watercolour butterflies fluttering lazily around grassland flower patches (1 draw call). */
export function createButterflies(
  centers: ReadonlyArray<{ x: number; z: number }>,
  heightAt: (x: number, z: number) => number,
  seed: number,
  count = 18,
): { mesh: THREE.InstancedMesh; capacity: number; update(elapsed: number): void; dispose(): void } {
  const rng = mulberry32(seed + 881);
  const geo = createWingedGeometry(0.11, 0.09);
  const mat = createPaintedMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'grassland-butterflies';
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  const data = Array.from({ length: count }, (_, i) => {
    const c = centers[i % centers.length] ?? { x: 0, z: -8 };
    return {
      cx: c.x + (rng() - 0.5) * 4,
      cz: c.z + (rng() - 0.5) * 4,
      rx: 1.2 + rng() * 2.2,
      rz: 1.2 + rng() * 2.2,
      speed: 0.35 + rng() * 0.35,
      phase: rng() * Math.PI * 2,
      hover: 0.9 + rng() * 1.1,
      flap: 8 + rng() * 4,
    };
  });
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    mesh.setColorAt(i, color.setHex(BUTTERFLY_COLORS[i % BUTTERFLY_COLORS.length]));
  }
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;

  const dummy = new THREE.Object3D();
  const update = (elapsed: number): void => {
    for (let i = 0; i < count; i++) {
      const b = data[i];
      const a = elapsed * b.speed + b.phase;
      const x = b.cx + Math.cos(a) * b.rx;
      const z = b.cz + Math.sin(a * 1.3) * b.rz;
      const y = heightAt(x, z) + b.hover + Math.sin(elapsed * 2.4 + b.phase) * 0.25;
      const dx = -Math.sin(a) * b.rx * b.speed;
      const dz = Math.cos(a * 1.3) * b.rz * b.speed * 1.3;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, Math.atan2(-dx, -dz), Math.sin(elapsed * b.flap + b.phase) * 0.22);
      const wingScale = 0.55 + 0.45 * Math.abs(Math.cos(elapsed * b.flap + b.phase));
      dummy.scale.set(wingScale, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0);

  return {
    mesh,
    capacity: count,
    update,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** Seconds between the starts of two passes of the migrating geese, and how long one pass takes. */
export const GEESE_CYCLE_SECONDS = 150;
export const GEESE_PASS_SECONDS = 80;

/**
 * L2 + L6: a distant flock high over the grassland (1 draw call). Normally it circles slowly; in autumn
 * (`setSeason(_, geese)` with geese above one half) it becomes a long V of geese crossing the whole sky in one
 * direction every couple of minutes, then an empty sky for a while. `birds` / `geese` (0..1) thin the flock.
 */
export function createSkyBirds(seed: number, count = 11): {
  mesh: THREE.InstancedMesh;
  update(elapsed: number): void;
  setSeason(birds: number, geese: number): void;
  dispose(): void;
} {
  const rng = mulberry32(seed + 919);
  const geo = createWingedGeometry(0.9, 0.55);
  const mat = new THREE.MeshBasicMaterial({ color: 0x4b566a, side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'grassland-sky-birds';
  mesh.frustumCulled = false;
  const circleCount = Math.min(count, 7);
  let shown = circleCount;
  let migrating = false;

  // dx: across the line of flight (alternating sides), dz: how far behind the leader.
  const offsets = Array.from({ length: count }, (_, i) => ({
    dx: (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 3.4,
    dz: Math.ceil(i / 2) * 2.8,
    dy: (rng() - 0.5) * 1.6,
    phase: rng() * Math.PI * 2,
  }));
  const dummy = new THREE.Object3D();
  const update = (elapsed: number): void => {
    let cx: number;
    let cz: number;
    let cy = 56;
    let fx: number;
    let fz: number;
    if (migrating) {
      // A straight pass from far north-east to far south-west, high above the castle's walk.
      const t = (elapsed % GEESE_CYCLE_SECONDS) / GEESE_PASS_SECONDS;
      const u = Math.min(1, t);
      const from = { x: 160, z: -430 };
      const to = { x: -120, z: 330 };
      cx = from.x + (to.x - from.x) * u;
      cz = from.z + (to.z - from.z) * u;
      cy = 68;
      const len = Math.hypot(to.x - from.x, to.z - from.z);
      fx = (to.x - from.x) / len;
      fz = (to.z - from.z) / len;
      mesh.visible = t < 1;
    } else {
      const theta = elapsed * 0.045;
      cx = Math.cos(theta) * 145;
      cz = -95 + Math.sin(theta) * 110;
      // Velocity of the ellipse (unnormalised is fine for the heading).
      fx = -Math.sin(theta) * 145;
      fz = Math.cos(theta) * 110;
      const l = Math.hypot(fx, fz) || 1;
      fx /= l;
      fz /= l;
      mesh.visible = shown > 0;
    }
    // The model's nose points along -Z; this yaw turns it to (fx, fz).
    const heading = Math.atan2(-fx, -fz);
    const flap = migrating ? 3.2 : 4.5;
    for (let i = 0; i < shown; i++) {
      const o = offsets[i];
      // Right of the line of flight is (-fz, fx); followers trail behind the leader.
      dummy.position.set(
        cx + -fz * o.dx - fx * o.dz,
        cy + o.dy + Math.sin(elapsed * 0.7 + o.phase) * 0.8,
        cz + fx * o.dx - fz * o.dz,
      );
      dummy.rotation.set(0, heading, Math.sin(elapsed * flap + o.phase) * 0.25);
      dummy.scale.set(0.75 + 0.25 * Math.sin(elapsed * flap + o.phase), 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.count = shown;
    mesh.instanceMatrix.needsUpdate = true;
  };

  const setSeason = (birds: number, geese: number): void => {
    migrating = geese > 0.5;
    shown = migrating
      ? Math.max(5, Math.round(count * Math.min(1, geese)))
      : Math.round(circleCount * Math.min(1, Math.max(0, birds)));
  };
  update(0);

  return {
    mesh,
    update,
    setSeason,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

/** L2: A cosy ginger cat sunbathing on the seaside plaza steps, breathing gently with a swaying tail. */
export function createSunbathingCat(pos: THREE.Vector3, yaw = 0.4): {
  group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
} {
  const group = new THREE.Group();
  group.name = 'seaside-sunbathing-cat';
  group.position.copy(pos);
  group.rotation.y = yaw;

  const GINGER = 0xd68c4a;
  const CREAM = 0xf2dec0;
  const EAR = 0xb86d34;

  const body = new PieceCollector()
    .sphere(0.19, GINGER, 0, 0.14, 0, 10) // curled body
    .sphere(0.11, GINGER, 0.15, 0.2, 0.05, 9) // head resting on paws
    .sphere(0.08, CREAM, 0.16, 0.1, 0.09, 7) // tucked paws
    .cone(0.035, 0.07, EAR, 0.11, 0.31, 0.02, 5) // ear 1
    .cone(0.035, 0.07, EAR, 0.18, 0.31, 0.08, 5) // ear 2
    .build('seaside-cat-body', 0x5c361a, false);
  group.add(body);

  const tailPivot = new THREE.Group();
  tailPivot.position.set(-0.14, 0.09, -0.06);
  const tail = new PieceCollector()
    .cyl(0.024, 0.032, 0.28, GINGER, -0.1, 0.02, -0.04, 6, Math.PI / 2, 0.4)
    .sphere(0.028, CREAM, -0.22, 0.02, -0.08, 6)
    .build('seaside-cat-tail', undefined, false);
  tailPivot.add(tail);
  group.add(tailPivot);

  return {
    group,
    update(elapsed: number) {
      body.scale.y = 1 + 0.04 * Math.sin(elapsed * 1.4);
      tailPivot.rotation.y = Math.sin(elapsed * 0.9) * 0.22;
    },
    dispose() {
      disposeObject3D(group);
    },
  };
}

/** L2: Occasional silver fish arching quietly out of the starlit lake and creating a soft ripple ring. */
export function createLakeFishLeap(
  waterY: number,
  ripples: RippleRings,
  seed: number,
): { mesh: THREE.Mesh; update(dt: number, elapsed: number): void; dispose(): void } {
  const rng = mulberry32(seed + 733);
  const fish = new PieceCollector()
    .sphere(0.11, 0x8fb0cc, 0, 0, 0, 7)
    .cone(0.07, 0.18, 0x7392ad, 0, 0, 0.14, 5)
    .build('starlake-fish', undefined, false);
  fish.scale.set(0.55, 0.85, 1.35);
  fish.visible = false;

  let cooldown = 9;
  let leapT = -1;
  let originX = 0;
  let originZ = -10;
  let angle = 0;
  let splashed = false;
  const LEAP_DUR = 0.85;

  return {
    mesh: fish,
    update(dt: number, _elapsed: number) {
      if (leapT < 0) {
        cooldown -= dt;
        if (cooldown <= 0) {
          const a = rng() * Math.PI * 2;
          const r = 6 + rng() * 14;
          originX = Math.cos(a) * r;
          originZ = Math.sin(a) * r;
          angle = rng() * Math.PI * 2;
          leapT = 0;
          splashed = false;
          fish.visible = true;
          ripples.spawn(originX, originZ, 0.45);
        }
        return;
      }
      leapT += dt;
      const u = leapT / LEAP_DUR;
      if (u >= 1) {
        fish.visible = false;
        if (!splashed) {
          splashed = true;
          ripples.spawn(originX + Math.cos(angle) * 1.2, originZ + Math.sin(angle) * 1.2, 0.7);
        }
        leapT = -1;
        cooldown = 12 + rng() * 10;
        return;
      }
      const dist = u * 1.2;
      const y = waterY - 0.1 + Math.sin(u * Math.PI) * 0.72;
      fish.position.set(originX + Math.cos(angle) * dist, y, originZ + Math.sin(angle) * dist);
      fish.rotation.set((0.5 - u) * 1.4, Math.atan2(-Math.cos(angle), -Math.sin(angle)), 0);
    },
    dispose() {
      disposeObject3D(fish);
    },
  };
}

/** L2: A dry little songbird sheltering from the rain under the garden eaves, gently tilting its head. */
export function createShelteredBird(pos: THREE.Vector3, yaw = 0): {
  group: THREE.Group;
  update(elapsed: number): void;
  dispose(): void;
} {
  const group = new THREE.Group();
  group.name = 'raingarden-sheltered-bird';
  group.position.copy(pos);
  group.rotation.y = yaw;

  const body = new PieceCollector()
    .sphere(0.085, 0x6f5742, 0, 0.08, 0, 8)
    .sphere(0.068, 0xd89d6b, 0, 0.075, 0.04, 7) // warm robin chest
    .box(0.04, 0.02, 0.12, 0x523f30, 0, 0.07, -0.09, 0, 0.25) // tail
    .build('raingarden-bird-body', undefined, false);
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.15, 0.04);
  const head = new PieceCollector()
    .sphere(0.055, 0x6f5742, 0, 0, 0, 7)
    .add(new THREE.ConeGeometry(0.016, 0.045, 5).rotateX(Math.PI / 2), 0xda9b3c, 0, -0.005, 0.06)
    .build('raingarden-bird-head', undefined, false);
  headPivot.add(head);
  group.add(body, headPivot);

  return {
    group,
    update(elapsed: number) {
      headPivot.rotation.y = Math.sin(elapsed * 0.85) * 0.42;
      headPivot.rotation.z = Math.sin(elapsed * 1.3 + 1.2) * 0.18;
      body.position.y = Math.abs(Math.sin(elapsed * 1.1)) * 0.008;
    },
    dispose() {
      disposeObject3D(group);
    },
  };
}

/** L2: A solitary alpine eagle soaring slowly in wide circles above the sea of clouds (1 draw call). */
export function createSoaringEagle(center: THREE.Vector3, radius = 38): {
  mesh: THREE.Mesh;
  update(elapsed: number): void;
  dispose(): void;
} {
  const geo = createWingedGeometry(1.45, 0.72);
  const mat = new THREE.MeshBasicMaterial({ color: 0x3b3530, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'snowpeak-eagle';
  mesh.frustumCulled = false;

  const update = (elapsed: number): void => {
    const a = elapsed * 0.14;
    const x = center.x + Math.cos(a) * radius;
    const z = center.z + Math.sin(a) * radius;
    const y = center.y + Math.sin(elapsed * 0.3) * 2.5;
    mesh.position.set(x, y, z);
    // Bank gently inward while soaring
    mesh.rotation.set(0.05, Math.atan2(Math.sin(a), -Math.cos(a)), 0.24);
  };
  update(0);

  return {
    mesh,
    update,
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
