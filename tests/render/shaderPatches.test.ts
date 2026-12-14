import * as THREE from 'three';
import { describe, expect, test } from 'vitest';
import { createPaintedMaterial } from '../../src/render/painted';
import { createFlowers } from '../../src/scenes/grassland/flowers';
import { createGrassField } from '../../src/scenes/grassland/grass';

/** Runs a material's onBeforeCompile against the stock toon shader and returns the patched sources. */
function patch(mat: THREE.Material): { vs: string; fs: string } {
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.toon.vertexShader,
    fragmentShader: THREE.ShaderLib.toon.fragmentShader,
  } as unknown as THREE.WebGLProgramParametersWithUniforms;
  mat.onBeforeCompile(shader, undefined as unknown as THREE.WebGLRenderer);
  return { vs: shader.vertexShader, fs: shader.fragmentShader };
}

const flat = () => 0;

describe('onBeforeCompile patches still find their target chunks in three\'s toon shader', () => {
  test('painted', () => {
    const { fs } = patch(createPaintedMaterial({}));
    expect(fs).toContain('uniform sampler2D uPaper');
    expect(fs).toContain('uShadowTint'); // pars
    expect(fs).toContain('outgoingLight *= 1.0 + ( paper - 0.5 )'); // main, before opaque_fragment
    expect(fs.indexOf('outgoingLight *= 1.0 + ( paper')).toBeLessThan(fs.indexOf('#include <opaque_fragment>'));
  });

  test('grass', () => {
    const field = createGrassField({ heightAt: flat, seed: 1 });
    field.prefill(new THREE.Vector3());
    let mat: THREE.Material | undefined;
    field.object.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) mat = (o as THREE.InstancedMesh).material as THREE.Material; });
    const { vs, fs } = patch(mat!);
    expect(vs).toContain('uniform vec2 uPlayer'); // common
    expect(vs).toContain('vBladeT = position.y'); // begin_vertex replaced
    expect(vs).not.toContain('#include <begin_vertex>');
    expect(fs).toContain('uniform vec3 uRootColor'); // common
    expect(fs).toContain('diffuseColor.rgb *= mix( uRootColor'); // color_fragment
    expect(fs).toContain('normal = normalize( vNormal );'); // normal_fragment_begin replaced
    expect(fs).toContain('uPaperStrength'); // painted patch still applied
    field.dispose();
  });

  test('flowers (stems and heads)', () => {
    const flowers = createFlowers(flat, [{ x: 0, z: 0 }], 1);
    const mats: THREE.Material[] = [];
    flowers.group.traverse((o) => { if ((o as THREE.InstancedMesh).isInstancedMesh) mats.push((o as THREE.InstancedMesh).material as THREE.Material); });
    expect(mats).toHaveLength(2);
    const [stem, head] = mats.map(patch);
    for (const { vs, fs } of [stem, head]) {
      expect(vs).toContain('uniform float uAmp'); // common
      expect(vs).toContain('windBend( base )'); // begin_vertex replaced
      expect(vs).not.toContain('#include <begin_vertex>');
      expect(fs).toContain('normal = normalize( vNormal );'); // normal_fragment_begin replaced
      expect(fs).toContain('uPaperStrength');
    }
    expect(head.vs).toContain('#define FLOWER_HEAD');
    expect(stem.vs).not.toContain('#define FLOWER_HEAD');
    flowers.dispose();
  });
});
