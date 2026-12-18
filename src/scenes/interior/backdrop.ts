import * as THREE from 'three';
import { WORLD } from '../../config';
import { currentSeason, seasonUniforms, type SeasonWeights } from '../../core/season';
import { disposeObject3D } from '../../render/dispose';
import { createPaintedMaterial } from '../../render/painted';
import { createSeasonalPaintedMaterial } from '../../render/seasonalPainted';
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

/** Painted exterior vista seen through interior windows and from the roof terrace; glides softly when riding (W6). */
export function createBackdrop(): { group: THREE.Group; update(dt: number, riding: boolean): void; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'interior-backdrop';

  // Reuse the grassland watercolour sky dome
  const sky = createSky();
  group.add(sky.mesh);

  const vista = new THREE.Group();
  vista.name = 'interior-backdrop-vista';

  // Lush grassland ground disc about 20 m below the castle floor
  const groundGeo = new THREE.CircleGeometry(GROUND_RADIUS, 48);
  groundGeo.rotateX(-Math.PI / 2);
  // L6: the meadow below the windows wears the grassland's season (its tint, its snow).
  const groundMat = createSeasonalPaintedMaterial('ground', { color: 0x739954 }, seasonUniforms);
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.y = GROUND_Y;
  ground.castShadow = false;
  ground.receiveShadow = false;
  vista.add(ground);

  // Three layered distant mountain silhouette rings fading into the warm horizon haze
  const rings = [
    buildMountainRing(140, 26, 14, 0.4, 0x6f9264),
    buildMountainRing(240, 44, 22, 2.1, 0x7a9688),
    buildMountainRing(360, 68, 30, 4.3, 0x9aa9b5),
  ];
  vista.add(...rings);
  group.add(vista);
  const ringBase = rings.map((r) => (r.material as THREE.MeshToonMaterial).color.clone());
  const skyHorizon = (sky.uniforms.uHorizon.value as THREE.Color).clone();
  const skyZenith = (sky.uniforms.uZenith.value as THREE.Color).clone();
  let seasonSeen: SeasonWeights | null = null;
  /** Follows the meadow's season: the near hills take its tint (autumn ochre, winter snow-pale), the sky its cast. */
  const applySeasonLook = (): void => {
    const look = currentSeason();
    if (look.weights === seasonSeen) return;
    seasonSeen = look.weights;
    rings.forEach((r, i) => {
      // The far ridges are mostly haze already: they take less of it.
      (r.material as THREE.MeshToonMaterial).color.copy(ringBase[i]).lerp(look.mountainTint, look.mountainMix * (1 - i * 0.25));
    });
    (sky.uniforms.uHorizon.value as THREE.Color).copy(skyHorizon).multiply(look.horizonMul);
    (sky.uniforms.uZenith.value as THREE.Color).copy(skyZenith).multiply(look.zenithMul);
  };
  applySeasonLook();

  // Clouds drift gently only while sitting & riding the castle (W6)
  const clouds = createClouds(WORLD.seed + 3, 4);
  group.add(clouds.group);

  let rideSpeed = 0;

  return {
    group,
    update(dt: number, riding: boolean) {
      applySeasonLook();
      const target = riding ? 1 : 0;
      rideSpeed += (target - rideSpeed) * (1 - Math.exp(-dt * 1.4));
      if (rideSpeed > 0.002) {
        // Gentle slow-train panorama drift across the hills and clouds
        vista.rotation.y += dt * 0.022 * rideSpeed;
        clouds.update(dt * 1.6 * rideSpeed);
      }
    },
    dispose() {
      disposeObject3D(group);
    },
  };
}
