import type * as THREE from 'three';
import { getRampTexture, styleUniforms } from './style';

/**
 * Compiles every shader program of `scene` and uploads the shared style textures, so the first rendered
 * frame after the fade-in does not stall. Every GameScene.load() should end with this. Tolerates renderers
 * without compileAsync/initTexture (test doubles) and never throws: a failed precompile only costs a hitch.
 */
export async function precompile(
  renderer: Partial<Pick<THREE.WebGLRenderer, 'compileAsync' | 'initTexture'>> | undefined,
  scene: THREE.Scene,
  camera: THREE.Camera,
): Promise<void> {
  if (!renderer) return;
  try {
    renderer.initTexture?.(getRampTexture());
    renderer.initTexture?.(styleUniforms.uPaper.value);
    if (typeof renderer.compileAsync === 'function') await renderer.compileAsync(scene, camera);
  } catch (err) {
    console.warn('precompile failed; shaders will compile on the first frame', err);
  }
}
