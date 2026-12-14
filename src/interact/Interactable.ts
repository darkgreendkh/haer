import type * as THREE from 'three';

export interface Interactable {
  /** Meshes under this object are hit-tested (recursive). They must own their materials. */
  readonly object: THREE.Object3D;
  /** Prompt text without the key, e.g. '添柴'; null = not interactable now (no highlight, no prompt). */
  prompt(): string | null;
  interact(): void;
  /** Overrides INTERACT.reach (metres from the camera). */
  readonly reach?: number;
}
