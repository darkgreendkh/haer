import type * as THREE from 'three';
import type { FrameContext } from '../core/GameScene';
import type { Interactable } from '../interact/Interactable';
import type { Box } from './interior/layout';

export interface RoomBuild {
  group: THREE.Group;
  interactables: Interactable[];
  lights: THREE.Light[];
  colliders?: Box[];
  update(dt: number, elapsed: number, frame?: FrameContext): void;
  dispose(): void;
}
