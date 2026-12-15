import * as THREE from 'three';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { createPaintedMaterial } from '../../render/painted';
import { sampleHeightGrid, type HeightFn } from '../grassland/terrain';

export interface HeightMeshOptions {
  heightAt: HeightFn;
  /** Edge length in metres; the square is centred on the origin. */
  size: number;
  /** Grid nodes per side (the same grid as addHeightfield with the same size and samples). */
  samples: number;
  name: string;
  /** Vertex colour; `slope` is the rise over one metre toward +X and +Z (hypot of the two). */
  colorAt(x: number, z: number, y: number, slope: number): THREE.ColorRepresentation;
}

/** Painted, vertex-coloured terrain mesh following `heightAt` at every grid node; receives shadows, casts none. */
export function buildHeightMesh(opts: HeightMeshOptions): THREE.Mesh {
  const { heightAt, size, samples } = opts;
  const segs = samples - 1;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heightAt(x, z);
    pos.setY(i, y);
    const slope = Math.hypot(heightAt(x + 1.0, z) - y, heightAt(x, z + 1.0) - y);
    col.set(opts.colorAt(x, z, y, slope));
    col.toArray(colors, i * 3);
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  const mesh = new THREE.Mesh(geo, createPaintedMaterial({ vertexColors: true }));
  mesh.name = opts.name;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

/** Adds a heightfield collider matching buildHeightMesh with the same heightAt, size and samples. */
export function addHeightfield(physics: PhysicsWorld, heightAt: HeightFn, size: number, samples: number): void {
  physics.addHeightfield(sampleHeightGrid(heightAt, size, samples), samples, size);
}
