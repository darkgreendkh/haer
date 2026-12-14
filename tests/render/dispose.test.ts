import * as THREE from 'three';
import { expect, test, vi } from 'vitest';
import { disposeObject3D } from '../../src/render/dispose';
import { getRampTexture, styleUniforms } from '../../src/render/style';

test('disposeObject3D frees geometry, materials, their textures and lights, but not app-global textures', () => {
  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry();
  const map = new THREE.Texture();
  const mat = new THREE.MeshBasicMaterial({ map });
  const shared = new THREE.MeshToonMaterial({ gradientMap: getRampTexture() });
  const custom = new THREE.Texture();
  const shader = new THREE.ShaderMaterial({ uniforms: { uTex: { value: custom }, uPaper: styleUniforms.uPaper } });
  const inst = new THREE.InstancedMesh(geo, mat, 2);
  const points = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial());
  const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  const light = new THREE.DirectionalLight();
  root.add(new THREE.Mesh(geo, [mat, shared]), new THREE.Mesh(geo, shader), inst, points, line, light);

  const spies = [geo, map, mat, shared, custom, shader, inst, points.geometry, points.material, line.geometry, line.material, light]
    .map((d) => vi.spyOn(d as { dispose(): void }, 'dispose'));
  const ramp = vi.spyOn(getRampTexture(), 'dispose');
  const paper = vi.spyOn(styleUniforms.uPaper.value, 'dispose');

  disposeObject3D(root);

  for (const s of spies) expect(s).toHaveBeenCalled();
  expect(ramp).not.toHaveBeenCalled();
  expect(paper).not.toHaveBeenCalled();
});
