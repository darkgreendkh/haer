import type * as THREE from 'three';
import type { SfxName } from '../audio/sfxLibrary';

export interface Interactable {
  /** Meshes under this object are hit-tested (recursive). They must own their materials. */
  readonly object: THREE.Object3D;
  /** Prompt text without the key, e.g. '添柴'; null = not interactable now (no highlight, no prompt). */
  prompt(): string | null;
  interact(): void;
  /** Overrides the prompt-table sound (PROMPT_SOUNDS) for this item; null = silent. */
  readonly sound?: SfxName | null;
  /** Overrides INTERACT.reach (metres from the camera). */
  readonly reach?: number;
}
