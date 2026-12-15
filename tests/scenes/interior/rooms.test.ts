import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { INTERACT, INTERIOR, PLAYER } from '../../../src/config';
import { InteractionSystem } from '../../../src/interact/InteractionSystem';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { InteriorScene } from '../../../src/scenes/interior/InteriorScene';
import { createBedroom } from '../../../src/scenes/interior/bedroom';
import { createLayout, type RoomId } from '../../../src/scenes/interior/layout';
import { createStudy } from '../../../src/scenes/interior/study';
import { createTerrace } from '../../../src/scenes/interior/terrace';

beforeAll(async () => {
  await initPhysics();
});

function lightSnapshot(root: THREE.Object3D): Array<[string, boolean]> {
  const out: Array<[string, boolean]> = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push([o.type, o.visible]);
  });
  return out;
}

test.each(['study', 'bedroom', 'terrace'] as const)('%s has between 5 and 10 interactables', (room) => {
  const layout = createLayout();
  const build =
    room === 'study' ? createStudy(layout) :
    room === 'bedroom' ? createBedroom(layout) :
    createTerrace(layout);
  expect(build.interactables.length).toBeGreaterThanOrEqual(5);
  expect(build.interactables.length).toBeLessThanOrEqual(10);

  // Every interactable mesh owns its material (not shared with another interactable or static mesh)
  const itemMats = new Map<THREE.Material, number>();
  const itemMeshes = new Set<THREE.Mesh>();
  build.interactables.forEach((item, idx) => {
    item.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name === 'outline') return;
      itemMeshes.add(m);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const prev = itemMats.get(mat);
        expect(prev === undefined || prev === idx, `${room}: material shared between items ${prev} and ${idx}`).toBe(true);
        itemMats.set(mat, idx);
      }
    });
  });
  build.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'outline' || itemMeshes.has(m)) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      expect(itemMats.has(mat), `${room}: interactable material shared with static mesh`).toBe(false);
    }
  });

  build.dispose();
});

test('lamps toggle by intensity only', () => {
  const layout = createLayout();
  for (const build of [createStudy(layout), createBedroom(layout)]) {
    const scene = new THREE.Scene();
    scene.add(build.group);
    for (const l of build.lights) scene.add(l);

    const lamp = build.interactables.find((it) => it.prompt() === '关灯');
    expect(lamp).toBeDefined();
    const lampLight = build.lights.find((l) => (l as THREE.PointLight).isPointLight) as THREE.PointLight;
    expect(lampLight).toBeDefined();
    expect(lampLight.castShadow).toBe(false);
    expect(lampLight.intensity).toBeGreaterThan(0);

    const before = lightSnapshot(scene);
    lamp!.interact();
    for (let i = 0; i < 30; i++) build.update(1 / 60, i / 60);
    expect(lightSnapshot(scene)).toEqual(before);
    expect(lampLight.intensity).toBe(0);
    expect(lamp!.prompt()).toBe('开灯');

    lamp!.interact();
    for (let i = 0; i < 30; i++) build.update(1 / 60, 0.5 + i / 60);
    expect(lightSnapshot(scene)).toEqual(before);
    expect(lampLight.intensity).toBeGreaterThan(0);
    expect(lamp!.prompt()).toBe('关灯');

    build.dispose();
  }
});

test('every interactable is reachable: some floor point within reach sees it unoccluded', async () => {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  const scene = new InteriorScene();
  await scene.load({
    renderer: {} as THREE.WebGLRenderer,
    camera,
    renderTarget: null,
    goTo: () => {},
    preload: () => {},
    isReady: () => false,
    release: () => {},
    has: () => true, // the magic door must lead somewhere to be pickable
    yieldFrame: () => Promise.resolve(),
  });
  scene.scene.updateMatrixWorld(true);

  const layout = createLayout();
  const sys = new InteractionSystem({ setPrompt: () => {} });

  // Bounds of each room floor for sampling standing positions
  const roomBounds: Record<RoomId, { x0: number; x1: number; z0: number; z1: number; y: number }> = {
    hall: { x0: -6.4, x1: 6.4, z0: -4.4, z1: 4.4, y: layout.rooms.hall.floorY },
    study: { x0: -6.4, x1: -0.5, z0: -0.5, z1: 4.4, y: layout.rooms.study.floorY },
    bedroom: { x0: 0.5, x1: 6.4, z0: -0.5, z1: 4.4, y: layout.rooms.bedroom.floorY },
    terrace: { x0: -1.6, x1: 5.6, z0: -2.6, z1: 2.6, y: layout.rooms.terrace.floorY },
  };

  for (const item of scene.interactables) {
    // Collect aim points: overall centre plus each non-outline child mesh centre (for multi-part items like curtains)
    const box = new THREE.Box3().setFromObject(item.object);
    const center = box.getCenter(new THREE.Vector3());
    const aimPoints: THREE.Vector3[] = [center];
    item.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name === 'outline') return;
      const mb = new THREE.Box3().setFromObject(m);
      if (!mb.isEmpty()) aimPoints.push(mb.getCenter(new THREE.Vector3()));
    });

    // Determine which room floor this item belongs to
    const roomId: RoomId =
      center.y >= layout.rooms.terrace.floorY - 0.5 ? 'terrace' :
      center.y >= layout.rooms.study.floorY - 0.5 ? (center.x < 0 ? 'study' : 'bedroom') :
      'hall';
    const b = roomBounds[roomId];
    const reach = item.reach ?? INTERACT.reach;

    let picked = false;
    // Sample candidate floor points in a grid inside the room
    const step = 0.45;
    for (let x = b.x0; x <= b.x1 && !picked; x += step) {
      for (let z = b.z0; z <= b.z1 && !picked; z += step) {
        const eyeY = b.y + PLAYER.eyeHeight;
        // Ensure standing point is actually above the room floor (not inside furniture)
        const ground = scene.physics.castRayDown(x, z, b.y + 0.5);
        if (ground === null || Math.abs(ground - b.y) > 0.15) continue;

        for (const target of aimPoints) {
          const dist = Math.hypot(x - target.x, eyeY - target.y, z - target.z);
          if (dist < 0.4 || dist > reach - 0.05) continue;
          camera.position.set(x, eyeY, z);
          camera.lookAt(target);
          camera.updateMatrixWorld(true);
          const hit = sys.update(camera, scene.physics, scene.interactables, false, true);
          if (hit === item) {
            picked = true;
            break;
          }
        }
      }
    }
    expect(picked, `item "${item.prompt()}" (${item.object.name}) at (${center.toArray().map((n) => n.toFixed(2)).join(',')}) in ${roomId} was not reachable`).toBe(true);
  }

  scene.dispose();
});

test('the whole interior stays within the draw-call and triangle budget', async () => {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
  const scene = new InteriorScene();
  await scene.load({
    renderer: {} as THREE.WebGLRenderer,
    camera,
    renderTarget: null,
    goTo: () => {},
    preload: () => {},
    isReady: () => false,
    release: () => {},
    has: () => false,
    yieldFrame: () => Promise.resolve(),
  });

  let drawCalls = 0;
  let triangles = 0;
  let shadowLights = 0;
  scene.scene.traverse((o) => {
    if ((o as THREE.Light).isLight && (o as THREE.Light).castShadow) shadowLights++;
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    drawCalls++;
    const idx = m.geometry.index;
    const count = idx ? idx.count : (m.geometry.getAttribute('position')?.count ?? 0);
    triangles += count / 3;
  });

  expect(shadowLights).toBe(1);
  expect(drawCalls).toBeLessThanOrEqual(INTERIOR.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(INTERIOR.maxTriangles);
  scene.dispose();
});
