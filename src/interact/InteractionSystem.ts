import * as THREE from 'three';
import { INTERACT } from '../config';
import type { PhysicsWorld } from '../physics/PhysicsWorld';
import type { Interactable } from './Interactable';

const CENTER = new THREE.Vector2(0, 0);

interface SavedEmissive {
  material: THREE.MeshToonMaterial;
  color: number;
  intensity: number;
}

export class InteractionSystem {
  private readonly raycaster = new THREE.Raycaster();
  private readonly hits: THREE.Intersection[] = [];
  private readonly saved: SavedEmissive[] = [];
  private current: Interactable | null = null;
  private lastPrompt: string | null | undefined = undefined;

  constructor(
    private readonly hud: { setPrompt(text: string | null): void },
    /** Called right after an item is used, with the prompt it showed (for its sound). */
    private readonly onInteract?: (item: Interactable, prompt: string | null) => void,
  ) {}

  /** Picks, highlights, prompts; calls interact() when `pressed`. Returns the picked item. */
  update(
    camera: THREE.Camera,
    physics: PhysicsWorld | null,
    items: readonly Interactable[],
    pressed: boolean,
    enabled: boolean,
  ): Interactable | null {
    if (!enabled) {
      this.clear();
      return null;
    }

    camera.updateMatrixWorld();
    this.raycaster.setFromCamera(CENTER, camera);

    let bestItem: Interactable | null = null;
    let bestDist = Infinity;
    let bestPrompt: string | null = null;

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const text = item.prompt();
      if (text === null) continue;
      const reach = item.reach ?? INTERACT.reach;
      this.raycaster.near = 0;
      this.raycaster.far = reach;
      this.hits.length = 0;
      this.raycaster.intersectObject(item.object, true, this.hits);
      for (let h = 0; h < this.hits.length; h++) {
        const hit = this.hits[h];
        if (hit.object.name === 'outline') continue;
        if (hit.distance <= reach && hit.distance < bestDist) {
          bestDist = hit.distance;
          bestItem = item;
          bestPrompt = text;
        }
        break;
      }
    }

    if (bestItem !== null && physics !== null) {
      // Invisible guards (railings, fences) keep the player in but never hide what is behind them.
      const occ = physics.castRay(this.raycaster.ray.origin, this.raycaster.ray.direction, bestDist, { throughGuards: true });
      if (occ !== null && occ < bestDist - INTERACT.occlusionSlack) {
        bestItem = null;
        bestPrompt = null;
      }
    }

    if (bestItem !== this.current) {
      this.restoreHighlight();
      this.current = bestItem;
      if (bestItem) this.applyHighlight(bestItem.object);
    }

    this.emitPrompt(bestPrompt);

    if (bestItem && pressed) {
      bestItem.interact();
      this.onInteract?.(bestItem, bestPrompt);
    }
    return bestItem;
  }

  /** Drops the highlight and the prompt (scene switch, pause). */
  clear(): void {
    this.restoreHighlight();
    this.current = null;
    this.emitPrompt(null);
  }

  private emitPrompt(text: string | null): void {
    if (text === this.lastPrompt) return;
    this.lastPrompt = text;
    this.hud.setPrompt(text);
  }

  private applyHighlight(root: THREE.Object3D): void {
    const seen = new Set<THREE.Material>();
    root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || mesh.name === 'outline') return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        if ((m as THREE.MeshToonMaterial).isMeshToonMaterial) {
          const toon = m as THREE.MeshToonMaterial;
          this.saved.push({
            material: toon,
            color: toon.emissive.getHex(),
            intensity: toon.emissiveIntensity,
          });
          toon.emissive.setHex(INTERACT.highlightColor);
          toon.emissiveIntensity = INTERACT.highlightIntensity;
        }
      }
    });
  }

  private restoreHighlight(): void {
    for (let i = 0; i < this.saved.length; i++) {
      const s = this.saved[i];
      s.material.emissive.setHex(s.color);
      s.material.emissiveIntensity = s.intensity;
    }
    this.saved.length = 0;
  }
}
