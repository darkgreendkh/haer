import * as THREE from 'three';
import { createNoise2D } from 'simplex-noise';
import { WORLD } from '../../config';
import { mulberry32 } from '../../core/random';

export type HeightFn = (x: number, z: number) => number;

export const CASTLE_X = 0;
export const CASTLE_Z = -60;
const CASTLE_FLAT_RADIUS = 25;
/** Distance over which a flattened pad blends back into the hills (kept wide so slopes stay gentle). */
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

/** Rolling hills (about +-6 m) with flat spawn and castle pads and a mountain rim that starts rising at r = 270 (so the boundary wall at 320 stands on a steep slope). */
export function createHeightFn(seed: number): HeightFn {
  const rand = mulberry32(seed);
  const broad = createNoise2D(rand);
  const fine = createNoise2D(rand);
  return (x, z) => {
    const hills = 5.5 * broad(x / 130, z / 130) + 2 * fine(x / 45, z / 45);
    const spawnW = smoothstep(WORLD.spawnFlatRadius, WORLD.spawnFlatRadius + PAD_BLEND, Math.hypot(x, z));
    const castleW = smoothstep(
      CASTLE_FLAT_RADIUS,
      CASTLE_FLAT_RADIUS + PAD_BLEND,
      Math.hypot(x - CASTLE_X, z - CASTLE_Z),
    );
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

/** Terrain mesh centred on the origin; vertex colours are grass green with noise and yellow-green patches. */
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
  const grass = new THREE.Color(0x4f8a35);
  const dry = new THREE.Color(0x9aa84a);
  const c = new THREE.Color();
  for (let n = 0; n < pos.count; n++) {
    const x = pos.getX(n);
    const z = pos.getZ(n);
    const y = heightAt(x, z);
    pos.setY(n, y);
    const patch = smoothstep(0.35, 0.7, patchNoise(x / 38, z / 38));
    c.copy(grass).lerp(dry, patch * 0.7);
    // Brightness variation from fine noise, slightly darker in hollows.
    const v = 1 + 0.12 * speckNoise(x / 6, z / 6) + 0.01 * Math.max(-6, Math.min(6, y));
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
