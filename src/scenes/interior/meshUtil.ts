import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addOutline } from '../../render/outline';
import { createPaintedMaterial } from '../../render/painted';

const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _quat = new THREE.Quaternion();
const _mat = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _scale = new THREE.Vector3(1, 1, 1);
const _col = new THREE.Color();

/** Collects positioned, rotated, vertex-coloured primitives to merge into one draw call. */
export class PieceCollector {
  private readonly pieces: THREE.BufferGeometry[] = [];

  add(
    raw: THREE.BufferGeometry,
    color: number,
    x = 0,
    y = 0,
    z = 0,
    rotY = 0,
    rotX = 0,
    rotZ = 0,
  ): this {
    raw.deleteAttribute('uv');
    const g = raw.index ? raw.toNonIndexed() : raw;
    if (g !== raw) raw.dispose();

    _euler.set(rotX, rotY, rotZ, 'YXZ');
    _quat.setFromEuler(_euler);
    _pos.set(x, y, z);
    _mat.compose(_pos, _quat, _scale);
    g.applyMatrix4(_mat);

    _col.setHex(color);
    const count = g.getAttribute('position').count;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) _col.toArray(arr, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.pieces.push(g);
    return this;
  }

  box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, rotY = 0, rotX = 0, rotZ = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, x, y, z, rotY, rotX, rotZ);
  }

  cyl(rTop: number, rBot: number, h: number, color: number, x = 0, y = 0, z = 0, segs = 12, rotX = 0, rotZ = 0): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, segs), color, x, y, z, 0, rotX, rotZ);
  }

  sphere(r: number, color: number, x = 0, y = 0, z = 0, segs = 10): this {
    return this.add(new THREE.SphereGeometry(r, segs, Math.max(6, Math.round(segs * 0.7))), color, x, y, z);
  }

  cone(r: number, h: number, color: number, x = 0, y = 0, z = 0, segs = 12): this {
    return this.add(new THREE.ConeGeometry(r, h, segs), color, x, y, z);
  }

  torus(r: number, tube: number, color: number, x = 0, y = 0, z = 0, rotX = 0, rotY = 0): this {
    return this.add(new THREE.TorusGeometry(r, tube, 8, 20), color, x, y, z, rotY, rotX, 0);
  }

  /** Merges all collected pieces into a single mesh with its own painted vertex-colour material + optional outline. */
  build(name: string, outlineHex?: number, castShadow = true): THREE.Mesh {
    const geo = mergeGeometries(this.pieces, false);
    for (const p of this.pieces) p.dispose();
    this.pieces.length = 0;
    if (!geo) throw new Error(`Failed to merge pieces for ${name}`);
    const mat = createPaintedMaterial({ vertexColors: true });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    if (outlineHex !== undefined) addOutline(mesh, new THREE.Color(outlineHex));
    return mesh;
  }
}

/** Creates a single painted mesh that owns its own MeshToonMaterial (safe for highlight). */
export function ownedMesh(
  geo: THREE.BufferGeometry,
  color: number,
  name: string,
  outlineHex?: number,
  castShadow = true,
): THREE.Mesh {
  const mat = createPaintedMaterial({ color });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  if (outlineHex !== undefined) addOutline(mesh, new THREE.Color(outlineHex));
  return mesh;
}
