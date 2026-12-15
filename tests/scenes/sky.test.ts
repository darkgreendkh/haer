import * as THREE from 'three';
import { expect, test } from 'vitest';
import { HORIZON_COLOR, SKY_GLSL, SUN_DIRECTION, createSky } from '../../src/scenes/grassland/sky';

test('createSky() with no options reproduces the grassland sky', () => {
  const sky = createSky();
  const u = sky.uniforms;
  expect((u.uHorizon.value as THREE.Color).getHex()).toBe(HORIZON_COLOR.getHex());
  expect((u.uHorizon.value as THREE.Color).getHex()).toBe(0xe3d6bd);
  expect((u.uZenith.value as THREE.Color).getHex()).toBe(0x7fa8d6);
  expect((u.uSunGlow.value as THREE.Color).getHex()).toBe(0xffe2b0);
  expect((u.uSunDir.value as THREE.Vector3).equals(SUN_DIRECTION)).toBe(true);
  expect(u.uStars.value).toBe(0);
  expect(u.uDiscRadius.value).toBe(0);
  expect(u.uWash.value).toBe(1);

  const mat = sky.mesh.material as THREE.ShaderMaterial;
  expect(mat.uniforms.uTime).toBe(u.uTime);
  sky.update(12.5);
  expect(u.uTime.value).toBe(12.5);
  expect(sky.mesh.frustumCulled).toBe(false);
});

test('options only change uniforms, so every sky shares one shader program', () => {
  const day = createSky();
  const night = createSky({
    horizon: new THREE.Color(0x1a2238),
    zenith: new THREE.Color(0x070b1c),
    glowColor: new THREE.Color(0xf4f0e0),
    glowDir: new THREE.Vector3(-0.3, 0.5, -0.8).normalize(),
    discRadius: 0.03,
    stars: 1,
    wash: 0.4,
  });
  const a = day.mesh.material as THREE.ShaderMaterial;
  const b = night.mesh.material as THREE.ShaderMaterial;
  expect(b.vertexShader).toBe(a.vertexShader);
  expect(b.fragmentShader).toBe(a.fragmentShader);
  expect(b.defines).toEqual(a.defines);
  expect((night.uniforms.uZenith.value as THREE.Color).getHex()).toBe(0x070b1c);
  expect(night.uniforms.uStars.value).toBe(1);
  expect(night.uniforms.uDiscRadius.value).toBe(0.03);
  expect(night.uniforms.uWash.value).toBe(0.4);
  // The grassland defaults are untouched by another sky's options.
  expect((day.uniforms.uZenith.value as THREE.Color).getHex()).toBe(0x7fa8d6);
});

test('SKY_GLSL defines skyColor', () => {
  expect(SKY_GLSL).toContain('vec3 skyColor( vec3 dir )');
  const frag = (createSky().mesh.material as THREE.ShaderMaterial).fragmentShader;
  expect(frag).toContain(SKY_GLSL);
  expect(frag).toContain('#include <tonemapping_fragment>');
  expect(SKY_GLSL).not.toContain('uPaper');
});

test('every sky has a meteor uniform, inactive by default, drawn by skyColor', () => {
  const day = createSky();
  const meteor = day.uniforms.uMeteor.value as THREE.Vector4;
  expect(meteor.toArray()).toEqual([0, 0, 0, 0]);
  expect((day.mesh.material as THREE.ShaderMaterial).uniforms.uMeteor).toBe(day.uniforms.uMeteor);
  expect(SKY_GLSL).toContain('uniform vec4 uMeteor;');
  expect(SKY_GLSL).toContain('vec3 skyMeteor( vec3 dir )');
  // Inactive meteors add exactly nothing, so the grassland and seaside skies are unchanged.
  expect(SKY_GLSL).toMatch(/if \( uMeteor\.w <= 0\.0 \) return vec3\( 0\.0 \);/);
  expect(SKY_GLSL).toContain('skyWash( dir ) + skyGlow( dir ) + skyStars( dir ) + skyMeteor( dir )');
  // Separate skies get separate meteors.
  expect(createSky().uniforms.uMeteor).not.toBe(day.uniforms.uMeteor);
});
