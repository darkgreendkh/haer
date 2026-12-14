import * as THREE from 'three';
import { PORTAL } from '../../config';
import type { SceneContext } from '../../core/GameScene';
import type { PhysicsWorld } from '../../physics/PhysicsWorld';
import { PortalDoor } from '../../portal/PortalDoor';
import type { Layout } from './layout';
import { WORLD_DIAL, magicDoorState } from './magicDoorState';

const WARM_WHITE = new THREE.Color(0xfff2dc);
const MAX_LIGHT_INTENSITY = 3;

export function createMagicDoor(layout: Layout, ctx: SceneContext, physics: PhysicsWorld): {
  door: PortalDoor;
  update(dt: number, player: THREE.Vector3): void;
  dispose(): void;
} {
  const door = new PortalDoor({
    id: 'magic-door',
    anchor: layout.magicDoor,
    physics,
    target: () => {
      const id = WORLD_DIAL[magicDoorState.dial].id;
      return ctx.has(id) ? { sceneId: id, portalId: 'magic-door' } : null;
    },
    ready: () => ctx.isReady(WORLD_DIAL[magicDoorState.dial].id),
    preparingPrompt: '门后的世界正在准备…',
    unavailablePrompt: '这扇门后还什么都没有',
    leafColor: 0x523520,
    frameColor: 0xc99c47,
  });

  // Spill light just inside the threshold (0.6 m inward along local -Z, 1.6 m high).
  // Added up front at intensity 0; only intensity and colour change later.
  const spillLight = new THREE.PointLight(0xfff2dc, 0, 12, 1.4);
  spillLight.name = 'magic-door-light';
  spillLight.castShadow = false;
  spillLight.position.set(0, 1.6, -0.6);
  door.group.add(spillLight);

  let trackedDial = magicDoorState.dial;
  let restTimer = 0;
  let requestedId: string | null = null;

  const syncLightColor = (dial: number) => {
    spillLight.color.setHex(WORLD_DIAL[dial].color).lerp(WARM_WHITE, 0.5);
  };
  syncLightColor(trackedDial);

  return {
    door,
    update(dt: number, player: THREE.Vector3) {
      const dial = magicDoorState.dial;
      if (dial !== trackedDial) {
        const oldId = WORLD_DIAL[trackedDial].id;
        if (requestedId === oldId || ctx.isReady(oldId)) {
          ctx.release(oldId);
        }
        requestedId = null;
        trackedDial = dial;
        restTimer = 0;
        syncLightColor(dial);
      }

      restTimer += dt;
      if (restTimer >= PORTAL.preloadDelay) {
        const targetId = WORLD_DIAL[dial].id;
        if (requestedId !== targetId && ctx.has(targetId)) {
          requestedId = targetId;
          ctx.preload(targetId);
        }
      }

      door.update(dt, player);
      spillLight.intensity = door.openness * MAX_LIGHT_INTENSITY;
    },
    dispose() {
      spillLight.dispose();
      door.dispose();
    },
  };
}
