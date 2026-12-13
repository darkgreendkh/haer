import * as THREE from 'three';
import { mulberry32 } from '../../core/random';
import { createPaintedMaterial } from '../../render/painted';

const DEFAULT_COUNT = 24;
/** Clouds spawn within this radius and wrap at +/- this X. */
const FIELD_RADIUS = 900;
const MIN_HEIGHT = 120;
const MAX_HEIGHT = 200;
/** Wind along +X, m/s. */
const DRIFT_SPEED = 2;
/** Clouds shrink to nothing over the last stretch before the wrap, so they never pop in or out. */
const EDGE_FADE = 150;
/**
 * Warm white albedo. Lit by the warm sun it lands at about 0.75 linear luminance, under the
 * 0.85 bloom threshold; shadowed sides take the painted material's blue-violet shadow tint.
 */
const CLOUD_COLOR = 0xccc8c2;

function edgeScale(x: number): number {
  return THREE.MathUtils.smoothstep(FIELD_RADIUS - Math.abs(x), 0, EDGE_FADE);
}

/** Flattened-sphere cumulus drifting along +X. Deterministic for a given seed. */
export function createClouds(seed: number, count = DEFAULT_COUNT): { group: THREE.Group; update(dt: number): void } {
  const rng = mulberry32(seed);
  const geometry = new THREE.SphereGeometry(1, 16, 10);
  const material = createPaintedMaterial({ color: CLOUD_COLOR });
  // Clouds sit 600-1300 m away, beyond fogFar: scene fog would flatten them to the horizon colour.
  material.fog = false;

  const group = new THREE.Group();
  group.name = 'clouds';
  for (let c = 0; c < count; c++) {
    const cloud = new THREE.Group();
    const r = FIELD_RADIUS * Math.sqrt(rng());
    const a = rng() * Math.PI * 2;
    cloud.position.set(r * Math.cos(a), MIN_HEIGHT + rng() * (MAX_HEIGHT - MIN_HEIGHT), r * Math.sin(a));
    cloud.rotation.y = (rng() - 0.5) * 0.6;

    const puffs = 5 + Math.floor(rng() * 5);
    const halfLen = 25 + rng() * 25;
    for (let p = 0; p < puffs; p++) {
      // Spread along the cloud's length; puffs are biggest in the middle and the base stays flat.
      const u = (p / (puffs - 1)) * 2 - 1;
      const size = (12 + rng() * 8) * (1 - 0.45 * Math.abs(u));
      const puff = new THREE.Mesh(geometry, material);
      puff.position.set(u * halfLen + (rng() - 0.5) * 8, rng() * size * 0.5, (rng() - 0.5) * 16);
      puff.scale.set(size * (1 + rng() * 0.4), size * 0.6, size);
      puff.castShadow = false;
      puff.receiveShadow = false;
      cloud.add(puff);
    }
    cloud.scale.setScalar(edgeScale(cloud.position.x));
    group.add(cloud);
  }

  return {
    group,
    update(dt: number) {
      for (const cloud of group.children) {
        cloud.position.x += DRIFT_SPEED * dt;
        if (cloud.position.x > FIELD_RADIUS) cloud.position.x -= 2 * FIELD_RADIUS;
        cloud.scale.setScalar(edgeScale(cloud.position.x));
      }
    },
  };
}
