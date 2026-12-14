import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { createPortalSurface, setPortalTexture } from '../../src/portal/surface';

describe('createPortalSurface', () => {
  test('the surface box lies behind the threshold and covers the doorway', () => {
    const w = 1.32;
    const h = 2.4;
    const d = 0.3;
    const mesh = createPortalSurface(w, h, d);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;

    expect(box.min.x).toBeCloseTo(-w / 2, 5);
    expect(box.max.x).toBeCloseTo(w / 2, 5);
    expect(box.min.y).toBeCloseTo(0, 5);
    expect(box.max.y).toBeCloseTo(h, 5);
    expect(box.min.z).toBeCloseTo(0, 5);
    expect(box.max.z).toBeCloseTo(d, 5);

    const mat = mesh.material as THREE.ShaderMaterial;
    expect(mat.side).toBe(THREE.BackSide);
    expect(mat.toneMapped).toBe(false);
    expect(mat.fog).toBe(false);
    expect(mesh.visible).toBe(false);

    const tex = new THREE.Texture();
    setPortalTexture(mesh, tex, new THREE.Vector2(1280, 720));
    expect(mat.uniforms.tPortal.value).toBe(tex);
    expect(mat.uniforms.uResolution.value.x).toBe(1280);
    expect(mat.uniforms.uResolution.value.y).toBe(720);

    tex.dispose();
    mesh.geometry.dispose();
    mat.dispose();
  });
});
