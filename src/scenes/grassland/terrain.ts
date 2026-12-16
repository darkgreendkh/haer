import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { CASTLE, WORLD } from '../../config';
import { mulberry32 } from '../../core/random';
import { castleRoute } from './castle/route';

export type HeightFn = (x: number, z: number) => number;

/** Distance over which the spawn pad blends back into the hills (kept wide so slopes stay gentle). */
const PAD_BLEND = 40;
/** The rim starts rising well inside the playable radius so the boundary wall (r = 320) stands on ground steeper than the climb limit. */
const HILL_START = 270;
const HILL_END = 395;
const HILL_LIFT = 85;
/** Rolling hills fade out over this band so the rim slope alone decides the steepness near the wall. */
const HILLS_FADE_START = 240;
const HILLS_FADE_END = 300;

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Rolling hills (about +-6 m) with a flat spawn pad, a calmer castle walkway and a mountain rim that starts rising at r = 270 (so the boundary wall at 320 stands on a steep slope). */
export function createHeightFn(seed: number): HeightFn {
  const rand = mulberry32(seed);
  const broad = createNoise2D(rand);
  const fine = createNoise2D(rand);
  return (x, z) => {
    const hills = 5.5 * broad(x / 130, z / 130) + 2 * fine(x / 45, z / 45);
    const spawnW = smoothstep(WORLD.spawnFlatRadius, WORLD.spawnFlatRadius + PAD_BLEND, Math.hypot(x, z));
    const { bandHalfWidth, bandBlend, hillKeep } = CASTLE.route;
    const castleW = hillKeep + (1 - hillKeep) * smoothstep(bandHalfWidth, bandHalfWidth + bandBlend, castleRoute.distanceTo(x, z, bandHalfWidth + bandBlend));
    const rim = HILL_LIFT * smoothstep(HILL_START, HILL_END, Math.hypot(x, z));
    const hillsW = 1 - smoothstep(HILLS_FADE_START, HILLS_FADE_END, Math.hypot(x, z));
    return hills * spawnW * castleW * hillsW + rim;
  };
}

/**
 * Samples `samples * samples` heights for PhysicsWorld.addHeightfield:
 * index k = i * samples + j, i along x, j along z, position -size/2 + i * size/(samples-1).
 */
export function sampleHeightGrid(heightAt: HeightFn, size: number, samples: number): Float32Array {
  const grid = new Float32Array(samples * samples);
  const step = size / (samples - 1);
  for (let i = 0; i < samples; i++) {
    for (let j = 0; j < samples; j++) {
      grid[i * samples + j] = heightAt(-size / 2 + i * step, -size / 2 + j * step);
    }
  }
  return grid;
}

/** Terrain mesh centred on the origin; V6 colour script: meadow green, golden grass waves, lavender hints, blue mountain rim. */
export function buildTerrainMesh(
  heightAt: HeightFn,
  size: number,
  segments: number,
  material: THREE.Material,
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(size, size, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const rand = mulberry32(WORLD.seed + 101);
  const patchNoise = createNoise2D(rand);
  const speckNoise = createNoise2D(rand);
  const lavenderNoise = createNoise2D(rand);
  const grass = new THREE.Color(0x4f8939);
  const golden = new THREE.Color(0xc4b156);
  const lavenderMeadow = new THREE.Color(0x6d7d5e);
  const distantBlue = new THREE.Color(0x4e70a2);
  const c = new THREE.Color();
  for (let n = 0; n < pos.count; n++) {
    const x = pos.getX(n);
    const z = pos.getZ(n);
    const y = heightAt(x, z);
    pos.setY(n, y);
    const patch = smoothstep(0.28, 0.72, patchNoise(x / 42, z / 42));
    const lav = smoothstep(0.45, 0.85, lavenderNoise(x / 55 + 3.1, z / 55 - 1.7));
    c.copy(grass).lerp(golden, patch * 0.72).lerp(lavenderMeadow, lav * 0.35);
    // Outer mountain rim blends smoothly into painterly atmospheric blue-violet distance (V6).
    const rimT = smoothstep(190, 355, Math.hypot(x, z));
    c.lerp(distantBlue, rimT * 0.78);
    // Brightness variation from fine noise, slightly darker in hollows.
    const v = 1 + 0.11 * speckNoise(x / 6, z / 6) + 0.01 * Math.max(-6, Math.min(6, y));
    colors[n * 3] = c.r * v;
    colors[n * 3 + 1] = c.g * v;
    colors[n * 3 + 2] = c.b * v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  return mesh;
}
