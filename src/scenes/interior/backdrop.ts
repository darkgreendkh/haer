import * as THREE from 'three';
import { WORLD } from '../../config';
import { disposeObject3D } from '../../render/dispose';
import { createPaintedMaterial } from '../../render/painted';
import { createClouds } from '../grassland/clouds';
import { createSky } from '../grassland/sky';

const GROUND_Y = -20;
const GROUND_RADIUS = 500;

/**
 * Builds an undulating circular mountain-silhouette ring at radius `r`, grounded at `GROUND_Y`
 * and rising to `baseH + amp * harmonics(theta)`. Faces inward toward the castle.
 */
function buildMountainRing(
  r: number,
  baseH: number,
  amp: number,
  phase: number,
  color: number,
  segments = 72,
): THREE.Mesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const theta = u * Math.PI * 2;
    const x = Math.cos(theta) * r;
    const z = Math.sin(theta) * r;
    const h =
      baseH +
      amp *
        (0.55 * Math.sin(theta * 3 + phase) +
          0.3 * Math.sin(theta * 7 - phase * 1.4) +
          0.15 * Math.cos(theta * 13 + phase * 2.1));
    // Bottom ring vertex, then ridge vertex
    positions.push(x, GROUND_Y - 5, z);
    uvs.push(u, 0);
    positions.push(x, GROUND_Y + Math.max(8, h), z);
    uvs.push(u, 1);
  }

  for (let i = 0; i < segments; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    // Inward-facing winding
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const mat = createPaintedMaterial({ color, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

/** Static painted exterior vista seen through interior windows and from the roof terrace. */
export function createBackdrop(): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'interior-backdrop';

  // Reuse the grassland watercolour sky dome (update is never called -> static view)
  const sky = createSky();
  group.add(sky.mesh);

  // Lush grassland ground disc about 20 m below the castle floor
  const groundGeo = new THREE.CircleGeometry(GROUND_RADIUS, 48);
  groundGeo.rotateX(-Math.PI / 2);
  const groundMat = createPaintedMaterial({ color: 0x739954 });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.y = GROUND_Y;
  ground.castShadow = false;
  ground.receiveShadow = false;
  group.add(ground);

  // Three layered distant mountain silhouette rings fading into the warm horizon haze
  group.add(buildMountainRing(140, 26, 14, 0.4, 0x6f9264));
  group.add(buildMountainRing(240, 44, 22, 2.1, 0x7a9688));
  group.add(buildMountainRing(360, 68, 30, 4.3, 0x9aa9b5));

  // A few static clouds (createClouds is not updated, so clouds stay still outside the windows)
  const clouds = createClouds(WORLD.seed + 3, 4);
  group.add(clouds.group);

  return {
    group,
    dispose() {
      disposeObject3D(group);
    },
  };
}
