import type * as THREE from 'three';
import { getRampTexture, styleUniforms } from './style';

export const PRECOMPILE_TIMEOUT_MS = 4000;

type PrecompileRenderer = Partial<
  Pick<THREE.WebGLRenderer, 'compileAsync' | 'initTexture' | 'getRenderTarget' | 'setRenderTarget'>
>;

/**
 * Compiles every shader program of `scene` and uploads the shared style textures, so the first rendered
 * frame after the fade-in does not stall. Every GameScene.load() should end with this. Tolerates renderers
 * without compileAsync/initTexture (test doubles) and never throws: a failed precompile only costs a hitch.
 */
export async function precompile(
  renderer: PrecompileRenderer | undefined,
  scene: THREE.Scene,
  camera: THREE.Camera,
  target?: THREE.WebGLRenderTarget | null,
): Promise<void> {
  if (!renderer) return;
  const hasTarget = target !== undefined && typeof renderer.setRenderTarget === 'function';
  const previous = hasTarget ? (renderer.getRenderTarget?.() ?? null) : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    if (hasTarget) renderer.setRenderTarget!(target);
    renderer.initTexture?.(getRampTexture());
    renderer.initTexture?.(styleUniforms.uPaper.value);
    if (typeof renderer.compileAsync === 'function') {
      let timedOut = false;
      const timeout = new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          timedOut = true;
          resolve();
        }, PRECOMPILE_TIMEOUT_MS);
      });
      await Promise.race([renderer.compileAsync(scene, camera), timeout]);
      if (timedOut) {
        console.warn(`precompile timed out after ${PRECOMPILE_TIMEOUT_MS} ms; continuing`);
      }
    }
  } catch (err) {
    console.warn('precompile failed; shaders will compile on the first frame', err);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (hasTarget) renderer.setRenderTarget!(previous);
  }
}
