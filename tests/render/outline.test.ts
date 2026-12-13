import * as THREE from 'three';
import { expect, test } from 'vitest';
import { addOutline } from '../../src/render/outline';
import { STYLE_PRESETS, applyStyle } from '../../src/render/style';

test('outline is a back-face child whose colour darkens the base in sRGB (perceptual) space', () => {
  applyStyle(STYLE_PRESETS.A); // outlineDarken 0.55
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ color: 0x9a9a9a }));
  const outline = addOutline(mesh);
  expect(outline.parent).toBe(mesh);
  const mat = outline.material as THREE.ShaderMaterial;
  expect(mat.side).toBe(THREE.BackSide);
  // getHex() reports sRGB: 0x9a (154) * 0.55 = 84.7 -> 0x55 per channel.
  const hex = (mat.uniforms.uColor.value as THREE.Color).getHex();
  for (const shift of [16, 8, 0]) expect((hex >> shift) & 0xff).toBeCloseTo(85, -0.5);
});
