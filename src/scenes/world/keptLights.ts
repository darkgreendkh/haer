import * as THREE from 'three';
import { loadWorldMemory, patchWorldMemory } from '../../core/settings';

/** The two ray queries keptLightSpot needs (PhysicsWorld provides both). */
export interface KeptLightRays {
  castRay(origin: THREE.Vector3Like, dir: THREE.Vector3Like, maxDist: number): number | null;
  castRayDown(x: number, z: number, fromY?: number): number | null;
}

/** How far in front of the feet a kept light is set down. */
export const KEPT_LIGHT_REACH = 0.85;

/**
 * Where a kept light lands when set down in front of the player (H3): `KEPT_LIGHT_REACH` ahead along `yaw`,
 * pulled back if a wall or rail is closer, and resting on whatever surface is there (floor, step, table top).
 * If the ground falls away ahead (deck edge, water) it is set at the player's feet instead of hanging in mid-air.
 */
export function keptLightSpot(rays: KeptLightRays, feet: THREE.Vector3, yaw: number, out = new THREE.Vector3()): THREE.Vector3 {
  const dx = -Math.sin(yaw);
  const dz = -Math.cos(yaw);
  let dist = KEPT_LIGHT_REACH;
  const wall = rays.castRay({ x: feet.x, y: feet.y + 0.35, z: feet.z }, { x: dx, y: 0, z: dz }, KEPT_LIGHT_REACH + 0.2);
  if (wall !== null) dist = Math.max(0.2, wall - 0.2);
  const x = feet.x + dx * dist;
  const z = feet.z + dz * dist;
  const ground = rays.castRayDown(x, z, feet.y + 0.6);
  if (ground === null || feet.y - ground > 0.45) return out.set(feet.x, feet.y + 0.01, feet.z);
  return out.set(x, ground + 0.01, z);
}

/** Quiet cap per world — no numbers or counters are ever shown (H3). */
export const MAX_KEPT_LIGHTS = 8;

const LIGHT_COLORS = [0xffdfa0, 0xffcaa2, 0xf6e6b4, 0xffd2a8];

/**
 * Persistent small storybook lights placed by the player (H3) in the castle hall or along the starlit lake.
 * Saved silently to WorldMemory so they remain softly glowing on future visits.
 */
export class KeptLightsGroup {
  readonly group = new THREE.Group();
  private readonly items: Array<{ mesh: THREE.Group; phase: number; baseScale: number }> = [];
  private readonly positions: Array<[number, number, number]> = [];
  private readonly baseGeo = new THREE.CylinderGeometry(0.055, 0.068, 0.04, 8);
  private readonly flameGeo = new THREE.SphereGeometry(0.055, 8, 6);
  private readonly baseMat = new THREE.MeshBasicMaterial({ color: 0x6b4d32 });

  constructor(private readonly sceneId: string) {
    this.group.name = `kept-lights-${sceneId}`;
    const saved = loadWorldMemory().keptLights[sceneId] ?? [];
    for (const pos of saved.slice(0, MAX_KEPT_LIGHTS)) {
      this.addVisual(pos);
    }
  }

  get count(): number {
    return this.positions.length;
  }

  place(pos: THREE.Vector3): boolean {
    const p: [number, number, number] = [
      Math.round(pos.x * 100) / 100,
      Math.round(pos.y * 100) / 100,
      Math.round(pos.z * 100) / 100,
    ];
    if (this.positions.length >= MAX_KEPT_LIGHTS) {
      // Quietly recycle the oldest light so the player can always leave a new one without seeing a cap error.
      this.positions.shift();
      const old = this.items.shift();
      if (old) {
        old.mesh.removeFromParent();
        // Saucer and flame geometry (and the saucer material) are shared by every light: free only its own flame.
        ((old.mesh.children[1] as THREE.Mesh | undefined)?.material as THREE.Material | undefined)?.dispose();
      }
    }
    this.addVisual(p);
    const mem = loadWorldMemory();
    patchWorldMemory({
      keptLights: {
        ...mem.keptLights,
        [this.sceneId]: [...this.positions],
      },
    });
    return true;
  }

  private addVisual(pos: [number, number, number]): void {
    const idx = this.positions.length;
    this.positions.push(pos);
    const holder = new THREE.Group();
    holder.position.set(pos[0], pos[1], pos[2]);

    const saucer = new THREE.Mesh(this.baseGeo, this.baseMat);
    saucer.position.y = 0.02;
    const glowColor = new THREE.Color(LIGHT_COLORS[idx % LIGHT_COLORS.length]).multiplyScalar(1.55);
    const flameMat = new THREE.MeshBasicMaterial({ color: glowColor });
    const flame = new THREE.Mesh(this.flameGeo, flameMat);
    flame.position.y = 0.11;
    flame.scale.set(0.9, 1.35, 0.9);
    holder.add(saucer, flame);
    this.group.add(holder);
    this.items.push({ mesh: holder, phase: idx * 1.7, baseScale: 1 });
  }

  update(elapsed: number): void {
    for (const it of this.items) {
      const flame = it.mesh.children[1];
      if (!flame) continue;
      const pulse = 0.92 + 0.12 * Math.sin(elapsed * 1.9 + it.phase);
      flame.scale.set(0.9 * pulse, 1.35 * pulse, 0.9 * pulse);
    }
  }

  dispose(): void {
    this.baseGeo.dispose();
    this.flameGeo.dispose();
    this.baseMat.dispose();
    for (const it of this.items) {
      const flame = it.mesh.children[1] as THREE.Mesh | undefined;
      if (flame) (flame.material as THREE.Material).dispose();
    }
    this.items.length = 0;
  }
}
