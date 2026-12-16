import * as THREE from 'three';
import { mulberry32 } from '../../core/random';
import { createPaintedMaterial } from '../../render/painted';
import { SUN_DIRECTION } from './sky';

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
  /**
   * Draw every puff of every cloud as one instance of a single InstancedMesh (one draw call; never frustum-culled,
   * since the instances drift). The clouds, their drift, wrap and edge fade are the same as without it.
   */
  merged?: boolean;
}

function edgeScale(x: number, fieldRadius: number, edgeFade: number): number {
  return THREE.MathUtils.smoothstep(fieldRadius - Math.abs(x), 0, edgeFade);
}

/**
 * Flattened-sphere cumulus drifting along +X. Deterministic for a given seed; unchanged when `opts` is omitted (one
 * mesh per puff, each cloud a child group). With `merged`, the group holds one InstancedMesh instead.
 */
export function createClouds(
  seed: number,
  count = DEFAULT_COUNT,
  opts?: CloudOptions,
): { group: THREE.Group; update(dt: number, windScale?: number): void; setTint(color: THREE.Color): void } {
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
  // V5: warm sunlit cream on sun-facing tops, cool lavender-blue watercolour shade on undersides.
  const baseCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    baseCompile.call(material, shader, renderer);
    shader.uniforms.uCloudSunDir = { value: SUN_DIRECTION };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloudWorldNormal;')
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvec3 cloudN = objectNormal;\n#ifdef USE_INSTANCING\n  cloudN = mat3( instanceMatrix ) * cloudN;\n#endif\nvCloudWorldNormal = normalize( mat3( modelMatrix ) * cloudN );',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <gradientmap_pars_fragment>', '#include <gradientmap_pars_fragment>\nuniform vec3 uCloudSunDir;\nvarying vec3 vCloudWorldNormal;')
      .replace(
        '#include <opaque_fragment>',
        `{
          float sunLit = smoothstep( -0.35, 0.55, dot( normalize( vCloudWorldNormal ), uCloudSunDir ) * 0.7 + vCloudWorldNormal.y * 0.35 );
          vec3 cloudTint = mix( vec3( 0.84, 0.89, 1.03 ), vec3( 1.08, 1.03, 0.94 ), sunLit );
          outgoingLight *= cloudTint;
        }
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => 'painted-cloud';

  const merged = opts?.merged === true;
  const group = new THREE.Group();
  group.name = 'clouds';
  // Merged: the cloud and puff transforms live in detached objects and are composed into the instance matrices.
  const clouds: THREE.Object3D[] = [];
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
      const puff = merged ? new THREE.Object3D() : new THREE.Mesh(geometry, material);
      puff.position.set(u * halfLen + (rng() - 0.5) * 8, rng() * size * 0.5, (rng() - 0.5) * 16);
      puff.scale.set(size * (1 + rng() * 0.4), size * 0.6, size);
      puff.castShadow = false;
      puff.receiveShadow = false;
      cloud.add(puff);
    }
    cloud.scale.setScalar(edgeScale(cloud.position.x, fieldRadius, edgeFade));
    if (merged) clouds.push(cloud);
    else group.add(cloud);
  }

  const baseColor = new THREE.Color(color);
  const setTint = (tint: THREE.Color): void => {
    material.color.copy(baseColor).multiply(tint);
  };

  const drift = (cloud: THREE.Object3D, dt: number, windScale: number): void => {
    cloud.position.x += DRIFT_SPEED * windScale * dt;
    if (cloud.position.x > fieldRadius) cloud.position.x -= 2 * fieldRadius;
    cloud.scale.setScalar(edgeScale(cloud.position.x, fieldRadius, edgeFade));
  };

  if (!merged) {
    return {
      group,
      setTint,
      update(dt: number, windScale = 1) {
        for (const cloud of group.children) drift(cloud, dt, windScale);
      },
    };
  }

  const total = clouds.reduce((n, cloud) => n + cloud.children.length, 0);
  const instanced = new THREE.InstancedMesh(geometry, material, total);
  instanced.name = 'clouds-instanced';
  instanced.castShadow = false;
  instanced.receiveShadow = false;
  instanced.frustumCulled = false;
  for (const cloud of clouds) for (const puff of cloud.children) puff.updateMatrix();
  const m = new THREE.Matrix4();
  const writeInstances = (): void => {
    let i = 0;
    for (const cloud of clouds) {
      cloud.updateMatrix();
      for (const puff of cloud.children) instanced.setMatrixAt(i++, m.multiplyMatrices(cloud.matrix, puff.matrix));
    }
    instanced.instanceMatrix.needsUpdate = true;
  };
  writeInstances();
  group.add(instanced);

  return {
    group,
    setTint,
    update(dt: number, windScale = 1) {
      for (const cloud of clouds) drift(cloud, dt, windScale);
      writeInstances();
    },
  };
}
