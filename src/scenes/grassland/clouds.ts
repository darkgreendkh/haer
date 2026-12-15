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

export interface CloudOptions {
  color?: number;
  minHeight?: number;
  maxHeight?: number;
  fieldRadius?: number;
}

function edgeScale(x: number, fieldRadius: number, edgeFade: number): number {
  return THREE.MathUtils.smoothstep(fieldRadius - Math.abs(x), 0, edgeFade);
}

/** Flattened-sphere cumulus drifting along +X. Deterministic for a given seed; unchanged when `opts` is omitted. */
export function createClouds(
  seed: number,
  count = DEFAULT_COUNT,
  opts?: CloudOptions,
): { group: THREE.Group; update(dt: number): void } {
  const rng = mulberry32(seed);
  const color = opts?.color ?? CLOUD_COLOR;
  const minHeight = opts?.minHeight ?? MIN_HEIGHT;
  const maxHeight = opts?.maxHeight ?? MAX_HEIGHT;
  const fieldRadius = opts?.fieldRadius ?? FIELD_RADIUS;
  const edgeFade = opts?.fieldRadius !== undefined ? Math.min(EDGE_FADE, fieldRadius * 0.2) : EDGE_FADE;

  const geometry = new THREE.SphereGeometry(1, 16, 10);
  const material = createPaintedMaterial({ color });
  // Clouds sit far out, often beyond fogFar: scene fog would flatten them to the horizon colour.
  material.fog = false;

  const group = new THREE.Group();
  group.name = 'clouds';
  for (let c = 0; c < count; c++) {
    const cloud = new THREE.Group();
    const r = fieldRadius * Math.sqrt(rng());
    const a = rng() * Math.PI * 2;
    cloud.position.set(r * Math.cos(a), minHeight + rng() * (maxHeight - minHeight), r * Math.sin(a));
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
    cloud.scale.setScalar(edgeScale(cloud.position.x, fieldRadius, edgeFade));
    group.add(cloud);
  }

  return {
    group,
    update(dt: number) {
      for (const cloud of group.children) {
        cloud.position.x += DRIFT_SPEED * dt;
        if (cloud.position.x > fieldRadius) cloud.position.x -= 2 * fieldRadius;
        cloud.scale.setScalar(edgeScale(cloud.position.x, fieldRadius, edgeFade));
      }
    },
  };
}
