import * as THREE from 'three';
import { mulberry32 } from '../core/random';

/** Darkest band never drops below this (0..255): shadows stay cool and readable, never dead black. */
const MIN_LEVEL = Math.ceil(0.35 * 255);

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Single-channel toon ramp. Index i maps to N.L remapped to [0, 1].
 * `bands` evenly spaced levels from MIN_LEVEL to 255; with softness > 0 each band edge becomes
 * a smoothstep whose width is `softness` of a band (softness is clamped to [0, 1]).
 */
export function createRampData(bands: number, softness: number, size = 256): Uint8Array {
  const n = Math.max(1, Math.round(bands));
  const s = Math.min(1, Math.max(0, softness));
  const data = new Uint8Array(size);
  if (n === 1) return data.fill(255);
  const step = (255 - MIN_LEVEL) / (n - 1);
  const halfW = (s * 0.5) / n;
  for (let i = 0; i < size; i++) {
    const t = size === 1 ? 1 : i / (size - 1);
    let v = MIN_LEVEL;
    for (let k = 1; k < n; k++) {
      const edge = k / n;
      v += step * (halfW > 0 ? smoothstep(edge - halfW, edge + halfW, t) : t >= edge ? 1 : 0);
    }
    data[i] = Math.min(255, Math.round(v));
  }
  return data;
}

/** Tileable single-channel value noise (two octaves on a wrapped lattice), centred around 128. */
export function createPaperNoiseTexture(size: number, seed: number): THREE.DataTexture {
  const rand = mulberry32(seed);
  const octaves = [
    { cells: 8, amp: 0.65 },
    { cells: 32, amp: 0.35 },
  ];
  const lattices = octaves.map((o) => Float32Array.from({ length: o.cells * o.cells }, () => rand()));
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      octaves.forEach((o, idx) => {
        const lat = lattices[idx];
        const fx = (x / size) * o.cells;
        const fy = (y / size) * o.cells;
        const x0 = Math.floor(fx);
        const y0 = Math.floor(fy);
        const x1 = (x0 + 1) % o.cells;
        const y1 = (y0 + 1) % o.cells;
        const sx = smoothstep(0, 1, fx - x0);
        const sy = smoothstep(0, 1, fy - y0);
        const top = lat[y0 * o.cells + x0] * (1 - sx) + lat[y0 * o.cells + x1] * sx;
        const bottom = lat[y1 * o.cells + x0] * (1 - sx) + lat[y1 * o.cells + x1] * sx;
        v += o.amp * (top * (1 - sy) + bottom * sy);
      });
      data[y * size + x] = Math.round(v * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}
