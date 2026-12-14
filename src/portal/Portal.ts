import type * as THREE from 'three';

export interface PortalLink {
  sceneId: string;
  portalId: string;
}

export interface Portal {
  readonly id: string;
  /** Threshold centre on the floor; local +Z points through the doorway, away from this scene. Rotated about Y only. */
  readonly anchor: THREE.Object3D;
  /** Screen-space box filling the doorway. PortalSystem sets its texture and visibility. */
  readonly surface: THREE.Mesh;
  /** 0 = shut (nothing to render or cross) .. 1 = fully open. */
  readonly openness: number;
  /** Where the doorway leads right now, or null. */
  link(): PortalLink | null;
  /** Called each frame on the far door while the near one is active: snaps it to the same openness. */
  mirror(openness: number): void;
}
