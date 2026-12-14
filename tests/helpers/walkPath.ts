import * as THREE from 'three';
import { expect } from 'vitest';
import { PLAYER } from '../../src/config';
import type { GameScene } from '../../src/core/GameScene';
import type { PlayerController } from '../../src/player/PlayerController';

export function walkPath(
  scene: GameScene,
  player: PlayerController,
  camera: THREE.PerspectiveCamera,
  path: Array<[number, number, number]>,
): THREE.Vector3 {
  const dt = 1 / 60;
  let elapsed = 0;
  const start = new THREE.Vector3(...path[0]);
  player.teleport(start, 0);
  // Settle onto floor
  for (let i = 0; i < 10; i++) {
    player.update(dt, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
  }

  for (let w = 1; w < path.length; w++) {
    const target = new THREE.Vector3(...path[w]);
    const horizDist = Math.hypot(target.x - player.position.x, target.z - player.position.z);
    const maxSec = (horizDist / PLAYER.walkSpeed) * 2 + 2;
    const maxSteps = Math.ceil(maxSec / dt);
    let reached = false;
    for (let s = 0; s < maxSteps; s++) {
      const dx = target.x - player.position.x;
      const dz = target.z - player.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.6 && Math.abs(player.position.y - target.y) < 0.8) {
        reached = true;
        break;
      }
      // yaw = 0 faces -Z; forward dir is (-sin(yaw), -cos(yaw))
      const wantYaw = Math.atan2(-dx, -dz);
      let dYaw = wantYaw - player.yaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const mouseDx = -dYaw / PLAYER.mouseSensitivity;
      player.update(dt, { forward: 1, right: 0, run: false, jump: false }, { dx: mouseDx, dy: 0 }, true);
      scene.physics.step(dt);
      elapsed += dt;
      scene.update({ dt, elapsed, player: player.position, camera });
    }
    expect(
      reached,
      `failed to reach waypoint ${w} (${target.toArray().join(',')}) from (${player.position.toArray().map((n) => n.toFixed(2)).join(',')})`,
    ).toBe(true);
  }
  return player.position.clone();
}
