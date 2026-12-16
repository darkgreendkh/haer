import * as THREE from 'three';
import { PLAYER, STARLAKE } from '../../config';
import { mulberry32 } from '../../core/random';
import type { StarlakeLayout } from './layout';

/** Horizontal speed of a firefly darting away from the player, m/s: faster than the player can run. */
const SCATTER_SPEED = 1.5 * PLAYER.runSpeed;
/** Fireflies settle this far outside scatterRadius; the player within scatterRadius + CALM_MARGIN keeps them away. */
const SCATTER_CLEARANCE = 0.3;
const CALM_MARGIN = 1;
/** Stillness seconds before scattered fireflies trust the player and gently orbit nearby (L5). */
const TRUST_STILL_SECONDS = 4.5;
/** Fireflies whose home is within this distance gather gently around a still player. */
const GATHER_HOME_RADIUS = 7.5;
/** Gentle orbit radius around a still player (strictly > PLAYER.capsuleRadius + 0.3). */
const ORBIT_MIN_RADIUS = 1.45;
const ORBIT_MAX_RADIUS = 2.35;
/** Exponential rate of the flight home once they have been calm for scatterTime, 1/s. */
const RETURN_RATE = 1.6;
/** Never closer to the ground (or the water) than this, metres. */
const MIN_CLEARANCE = 0.3;
/** Wander amplitudes around home, metres (horizontal per axis, vertical). */
const WANDER_XZ = 0.5;
const WANDER_XZ_FINE = 0.15;
const WANDER_Y = 0.25;
/** Motes: drift amplitudes over the lake, metres. */
const MOTE_DRIFT_XZ = 1.2;
const MOTE_DRIFT_Y = 0.25;
/** Projected size scale: pixels for a 1 m point at 1 m (about a 1080p viewport at 70 degrees). */
const PIXELS_PER_METRE = 800;

/** Yellow-green firefly glow and pale moonlit motes; the cores stay above the 0.85 bloom threshold. */
const FIREFLY_COLOR = new THREE.Color(0xd4ff6a).multiplyScalar(2.0);
const MOTE_COLOR = new THREE.Color(0xcfe0ff).multiplyScalar(1.6);

const VERT = /* glsl */ `
attribute float aSeed;
uniform float uSize;
uniform float uPixels;
uniform float uTime;
uniform float uFlickerMin;
varying float vGlow;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp( uSize * uPixels / max( -mv.z, 0.1 ), 1.5, 48.0 );
  float f = 0.5 + 0.5 * sin( uTime * ( 1.3 + aSeed * 1.7 ) + aSeed * 40.0 );
  vGlow = mix( uFlickerMin, 1.0, f );
}
`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vGlow;
void main() {
  float r = length( gl_PointCoord - 0.5 ) * 2.0;
  if ( r > 1.0 ) discard;
  // A bright round core (full uColor at the centre) inside a soft halo.
  float core = 1.0 - smoothstep( 0.0, 0.35, r );
  float halo = 0.35 * ( 1.0 - r ) * ( 1.0 - r );
  gl_FragColor = vec4( uColor * vGlow * ( core + halo ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function glowPoints(name: string, positions: Float32Array, seeds: Float32Array, color: THREE.Color, size: number, flickerMin: number) {
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const uniforms = {
    uColor: { value: color },
    uSize: { value: size },
    uPixels: { value: PIXELS_PER_METRE },
    uTime: { value: 0 },
    uFlickerMin: { value: flickerMin },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const points = new THREE.Points(geo, mat);
  points.name = name;
  // They move every frame, and the portal's oblique projection breaks culling anyway.
  points.frustumCulled = false;
  return { points, attr, uniforms };
}

/**
 * STARLAKE.fireflies fireflies wandering slowly round homes 0.5-2.5 m above the meadow (and the reeds at its shore);
 * within scatterRadius of the player they dart away, and scatterTime seconds after the player has gone they drift
 * home. STARLAKE.motes motes float slowly over the lake, ignoring the player. One additive Points draw each.
 */
export function createFireflies(layout: StarlakeLayout, seed: number): {
  fireflies: THREE.Points; motes: THREE.Points;
  update(dt: number, elapsed: number, player: THREE.Vector3 | null): void;
  positionOf(i: number, out: THREE.Vector3): THREE.Vector3;
  homeOf(i: number, out: THREE.Vector3): THREE.Vector3;
  dispose(): void } {
  const rng = mulberry32(seed + 404);
  const n = STARLAKE.fireflies;
  const [mx, mz] = layout.meadow.center;
  const groundAt = (x: number, z: number): number => Math.max(layout.heightAt(x, z), layout.waterY);

  const homes = new Float32Array(n * 3);
  /** Per firefly: wander frequencies (x, z, y) and phases (x, z, y, fine). */
  const freq = new Float32Array(n * 3);
  const phase = new Float32Array(n * 4);
  /** Scatter displacement (x, z) and the unit direction used when the player stands exactly on one. */
  const offset = new Float32Array(n * 2);
  const escape = new Float32Array(n * 2);
  const calm = new Float32Array(n).fill(STARLAKE.scatterTime);
  const ffSeeds = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = layout.meadow.radius * Math.sqrt(rng());
    const th = rng() * Math.PI * 2;
    const x = mx + r * Math.cos(th);
    const z = mz + r * Math.sin(th);
    homes.set([x, groundAt(x, z) + 0.5 + 2 * rng(), z], i * 3);
    freq.set([0.25 + 0.35 * rng(), 0.25 + 0.35 * rng(), 0.4 + 0.5 * rng()], i * 3);
    phase.set([rng() * 6.283, rng() * 6.283, rng() * 6.283, rng() * 6.283], i * 4);
    const e = rng() * Math.PI * 2;
    escape.set([Math.cos(e), Math.sin(e)], i * 2);
    ffSeeds[i] = rng();
  }

  const m = STARLAKE.motes;
  const moteBase = new Float32Array(m * 3);
  const moteFreq = new Float32Array(m * 3);
  const motePhase = new Float32Array(m * 3);
  const moteSeeds = new Float32Array(m);
  // Motes start well inside the narrowest part of the lake, so their drift never carries them over the shore.
  let narrowest = Infinity;
  for (let k = 0; k < 72; k++) narrowest = Math.min(narrowest, layout.shoreRadiusAt((k / 72) * Math.PI * 2));
  const moteRange = narrowest - MOTE_DRIFT_XZ * 1.5 - 2;
  for (let i = 0; i < m; i++) {
    const r = moteRange * Math.sqrt(rng());
    const th = rng() * Math.PI * 2;
    moteBase.set([r * Math.cos(th), layout.waterY + 0.6 + 1.4 * rng(), r * Math.sin(th)], i * 3);
    moteFreq.set([0.04 + 0.08 * rng(), 0.04 + 0.08 * rng(), 0.1 + 0.15 * rng()], i * 3);
    motePhase.set([rng() * 6.283, rng() * 6.283, rng() * 6.283], i * 3);
    moteSeeds[i] = rng();
  }

  const ff = glowPoints('starlake-fireflies', new Float32Array(n * 3), ffSeeds, FIREFLY_COLOR, 0.09, 0.55);
  const motes = glowPoints('starlake-motes', new Float32Array(m * 3), moteSeeds, MOTE_COLOR, 0.07, 0.8);
  const fpos = ff.attr.array as Float32Array;
  const mpos = motes.attr.array as Float32Array;

  const R = STARLAKE.scatterRadius;
  let lastPx = NaN;
  let lastPz = NaN;
  let stillSeconds = 0;

  const place = (dt: number, t: number, player: THREE.Vector3 | null): void => {
    // L5: track player stillness; if they linger quietly in the meadow, fireflies gently gather back around them.
    if (player && dt > 0) {
      const moved = Number.isNaN(lastPx) ? 1 : Math.hypot(player.x - lastPx, player.z - lastPz);
      if (moved < 0.08 * Math.max(dt * 10, 1)) {
        stillSeconds += dt;
      } else {
        stillSeconds = 0;
      }
      lastPx = player.x;
      lastPz = player.z;
    } else if (!player) {
      stillSeconds = 0;
      lastPx = NaN;
      lastPz = NaN;
    }
    const trusting = stillSeconds >= TRUST_STILL_SECONDS;

    for (let i = 0; i < n; i++) {
      const h = i * 3;
      const p = i * 4;
      const o = i * 2;
      const bx = homes[h] + WANDER_XZ * Math.sin(freq[h] * t + phase[p]) + WANDER_XZ_FINE * Math.sin(2.3 * freq[h] * t + phase[p + 3]);
      const bz = homes[h + 2] + WANDER_XZ * Math.sin(freq[h + 1] * t + phase[p + 1]) + WANDER_XZ_FINE * Math.cos(2.1 * freq[h + 1] * t + phase[p + 3]);
      const by = homes[h + 1] + WANDER_Y * Math.sin(freq[h + 2] * t + phase[p + 2]);

      if (player) {
        const homeDist = Math.hypot(homes[h] - player.x, homes[h + 2] - player.z);
        if (trusting && homeDist < GATHER_HOME_RADIUS) {
          // Gently orbit around the calm player at 1.45-2.35 m without ever intruding on their space.
          const orbitR = ORBIT_MIN_RADIUS + ffSeeds[i] * (ORBIT_MAX_RADIUS - ORBIT_MIN_RADIUS);
          const orbitAng = phase[p] + t * (0.28 + 0.18 * ffSeeds[i]);
          const goalX = player.x + Math.cos(orbitAng) * orbitR;
          const goalZ = player.z + Math.sin(orbitAng) * orbitR;
          const k = 1 - Math.exp(-0.9 * dt);
          offset[o] += (goalX - bx - offset[o]) * k;
          offset[o + 1] += (goalZ - bz - offset[o + 1]) * k;
        } else {
          const vx = bx + offset[o] - player.x;
          const vz = bz + offset[o + 1] - player.z;
          const dist = Math.hypot(vx, vz);
          if (dist < R) {
            const ux = dist > 1e-4 ? vx / dist : escape[o];
            const uz = dist > 1e-4 ? vz / dist : escape[o + 1];
            const step = Math.min(R + SCATTER_CLEARANCE - dist, SCATTER_SPEED * dt);
            offset[o] += ux * step;
            offset[o + 1] += uz * step;
          }
          if (dist < R + CALM_MARGIN) {
            calm[i] = 0;
          } else {
            calm[i] += dt;
            if (calm[i] >= STARLAKE.scatterTime) {
              const k = Math.exp(-RETURN_RATE * dt);
              offset[o] *= k;
              offset[o + 1] *= k;
            }
          }
        }
      }

      const x = bx + offset[o];
      const z = bz + offset[o + 1];
      fpos[h] = x;
      fpos[h + 1] = Math.max(by, groundAt(x, z) + MIN_CLEARANCE);
      fpos[h + 2] = z;
    }

    for (let i = 0; i < m; i++) {
      const h = i * 3;
      mpos[h] = moteBase[h] + MOTE_DRIFT_XZ * Math.sin(moteFreq[h] * t + motePhase[h]);
      mpos[h + 1] = moteBase[h + 1] + MOTE_DRIFT_Y * Math.sin(moteFreq[h + 2] * t + motePhase[h + 2]);
      mpos[h + 2] = moteBase[h + 2] + MOTE_DRIFT_XZ * Math.cos(moteFreq[h + 1] * t + motePhase[h + 1]);
    }
    ff.attr.needsUpdate = true;
    motes.attr.needsUpdate = true;
    ff.uniforms.uTime.value = t;
    motes.uniforms.uTime.value = t;
  };
  place(0, 0, null);

  return {
    fireflies: ff.points,
    motes: motes.points,
    update(dt, elapsed, player) {
      place(dt, elapsed, player);
    },
    positionOf(i, out) {
      return out.set(fpos[i * 3], fpos[i * 3 + 1], fpos[i * 3 + 2]);
    },
    homeOf(i, out) {
      return out.set(homes[i * 3], homes[i * 3 + 1], homes[i * 3 + 2]);
    },
    dispose() {
      ff.points.geometry.dispose();
      (ff.points.material as THREE.Material).dispose();
      motes.points.geometry.dispose();
      (motes.points.material as THREE.Material).dispose();
    },
  };
}
