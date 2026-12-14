import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { INTERACT, PLAYER, SEASIDE } from '../../../src/config';
import type { SceneContext } from '../../../src/core/GameScene';
import { InteractionSystem } from '../../../src/interact/InteractionSystem';
import { initPhysics } from '../../../src/physics/PhysicsWorld';
import { SeasideScene } from '../../../src/scenes/seaside/SeasideScene';
import { createSeasideLayout } from '../../../src/scenes/seaside/layout';
import { createSeasideProps } from '../../../src/scenes/seaside/props';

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

function makeCtx(): SceneContext {
  return {
    renderer: {} as THREE.WebGLRenderer,
    camera: new THREE.PerspectiveCamera(70, 1, 0.1, 1000),
    renderTarget: null,
    goTo: () => {},
    preload: () => {},
    isReady: () => false,
    release: () => {},
    has: () => false,
    yieldFrame: () => Promise.resolve(),
  };
}

test('the seaside has between 5 and 10 interactables (the return door not counted)', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const props = createSeasideProps(layout);
  expect(props.interactables.length).toBeGreaterThanOrEqual(5);
  expect(props.interactables.length).toBeLessThanOrEqual(10);
  props.dispose();
});

test('gulls cannot be startled again while they are flying, and land back where they were', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const props = createSeasideProps(layout);
  const gullsItem = props.interactables.find((it) => it.prompt() === '惊动海鸥');
  expect(gullsItem).toBeDefined();

  let gullMesh: THREE.InstancedMesh | undefined;
  props.group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) gullMesh = o as THREE.InstancedMesh;
  });
  expect(gullMesh).toBeDefined();
  expect(gullMesh!.count).toBeGreaterThanOrEqual(SEASIDE.gulls);

  // Record initial perched positions of all SEASIDE.gulls interactive gulls
  const mat = new THREE.Matrix4();
  const initialPos: THREE.Vector3[] = [];
  for (let i = 0; i < SEASIDE.gulls; i++) {
    gullMesh!.getMatrixAt(i, mat);
    initialPos.push(new THREE.Vector3().setFromMatrixPosition(mat));
  }

  // Startle gulls
  gullsItem!.interact();
  props.update(0.5, 0.5);
  expect(gullsItem!.prompt()).toBeNull();

  // Confirm they lifted off
  gullMesh!.getMatrixAt(0, mat);
  const midPos = new THREE.Vector3().setFromMatrixPosition(mat);
  expect(midPos.y).toBeGreaterThan(initialPos[0].y + 0.3);

  // Interacting again while flying is ignored
  gullsItem!.interact();

  // Advance 12 seconds -> all gulls land back at their original perches
  const dt = 0.05;
  let elapsed = 0.5;
  for (let i = 0; i < Math.ceil(12 / dt); i++) {
    elapsed += dt;
    props.update(dt, elapsed);
  }
  expect(gullsItem!.prompt()).toBe('惊动海鸥');
  for (let i = 0; i < SEASIDE.gulls; i++) {
    gullMesh!.getMatrixAt(i, mat);
    const landed = new THREE.Vector3().setFromMatrixPosition(mat);
    expect(landed.distanceTo(initialPos[i]), `gull ${i}`).toBeLessThan(0.05);
  }

  props.dispose();
});

test('a thrown pebble lands in the sea and its ripple fades out', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const props = createSeasideProps(layout);
  const pebbleItem = props.interactables.find((it) => it.prompt() === '往海里扔石子');
  expect(pebbleItem).toBeDefined();

  const thrownPebbles: THREE.Mesh[] = [];
  const ripples: THREE.Mesh[] = [];
  props.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name.startsWith('seaside-thrown-pebble-')) thrownPebbles.push(m);
    if (m.name.startsWith('seaside-pebble-ripple-')) ripples.push(m);
  });
  expect(thrownPebbles).toHaveLength(3);
  expect(ripples).toHaveLength(3);

  // Throw one pebble and step until it splashes into the sea
  pebbleItem!.interact();
  expect(thrownPebbles[0].visible).toBe(true);

  const dt = 1 / 60;
  let elapsed = 0;
  let splashPos: THREE.Vector3 | null = null;
  for (let i = 0; i < 240; i++) {
    elapsed += dt;
    props.update(dt, elapsed);
    if (ripples[0].visible) {
      splashPos = ripples[0].position.clone();
      break;
    }
  }
  expect(splashPos).not.toBeNull();
  expect(Math.abs(splashPos!.y - layout.seaLevel)).toBeLessThan(0.15);
  // Horizontal landing spot is outside the pier (x in [-3,3], z in [-34,-12])
  const insidePier = Math.abs(splashPos!.x) <= 3.0 && splashPos!.z >= -34.0 && splashPos!.z <= -12.0;
  expect(insidePier).toBe(false);

  // Ripple fades out within 2 seconds
  for (let i = 0; i < Math.ceil(2.0 / dt); i++) {
    elapsed += dt;
    props.update(dt, elapsed);
  }
  expect(ripples[0].visible).toBe(false);

  // Pressing 4 times in a row uses at most 3 pebble meshes
  for (let k = 0; k < 4; k++) {
    pebbleItem!.interact();
    props.update(0.05, elapsed + k * 0.05);
  }
  const activeCount = thrownPebbles.filter((p) => p.visible).length;
  expect(activeCount).toBeLessThanOrEqual(3);

  props.dispose();
});

test('lanterns toggle without adding or hiding lights', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const props = createSeasideProps(layout);
  const scene = new THREE.Scene();
  scene.add(props.group);
  for (const l of props.lights) scene.add(l);

  const lanterns = props.interactables.find((it) => it.prompt() === '点亮灯笼');
  expect(lanterns).toBeDefined();

  let lanternMesh: THREE.Mesh | undefined;
  lanterns!.object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.name === 'seaside-lantern-globes') lanternMesh = m;
  });
  expect(lanternMesh).toBeDefined();
  const mat = lanternMesh!.material as THREE.MeshBasicMaterial;
  const offHex = mat.color.getHex();

  const before = lightSnapshot(scene);
  lanterns!.interact();
  props.update(0.1, 0.1);

  expect(lightSnapshot(scene)).toEqual(before);
  expect(lanterns!.prompt()).toBe('熄灭灯笼');
  expect(mat.color.getHex()).not.toBe(offHex);

  lanterns!.interact();
  props.update(0.1, 0.2);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(lanterns!.prompt()).toBe('点亮灯笼');
  expect(mat.color.getHex()).toBe(offHex);

  props.dispose();
});

test('every interactable is reachable: some standing point within reach sees it unoccluded', async () => {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  const scene = new SeasideScene();
  await scene.load(makeCtx());
  scene.scene.updateMatrixWorld(true);

  const layout = createSeasideLayout(SEASIDE.seed);
  const sys = new InteractionSystem({ setPrompt: () => {} });

  // Sample walkable standing zones: lane, plaza, quay, pier
  const zones: Array<{ x0: number; x1: number; z0: number; z1: number; step: number }> = [
    { x0: -3.6, x1: 3.6, z0: 4.0, z1: 25.0, step: 0.9 },     // lane & upper terrace
    { x0: -10.8, x1: 10.8, z0: -4.2, z1: 4.0, step: 1.0 },   // harbour plaza
    { x0: -23.0, x1: 23.0, z0: -11.5, z1: -4.5, step: 1.2 }, // quay
    { x0: -2.2, x1: 2.2, z0: -33.2, z1: -11.5, step: 1.0 },  // pier
  ];

  for (const item of scene.interactables) {
    if (item.prompt() === null) continue;
    const aimPoints: THREE.Vector3[] = [];
    const box = new THREE.Box3().setFromObject(item.object);
    if (!box.isEmpty()) aimPoints.push(box.getCenter(new THREE.Vector3()));
    item.object.traverse((o) => {
      const im = o as THREE.InstancedMesh;
      if (im.isInstancedMesh) {
        const m4 = new THREE.Matrix4();
        const p = new THREE.Vector3();
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, m4);
          p.setFromMatrixPosition(m4).applyMatrix4(im.matrixWorld);
          aimPoints.push(p.clone());
        }
        return;
      }
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name === 'outline' || !m.visible) return;
      const mb = new THREE.Box3().setFromObject(m);
      if (!mb.isEmpty()) aimPoints.push(mb.getCenter(new THREE.Vector3()));
    });

    const reach = item.reach ?? INTERACT.reach;
    let picked = false;

    for (const z of zones) {
      for (let x = z.x0; x <= z.x1 && !picked; x += z.step) {
        for (let gz = z.z0; gz <= z.z1 && !picked; gz += z.step) {
          const ground = scene.physics.castRayDown(x, gz, layout.heightAt(x, gz) + 2.0);
          if (ground === null || Math.abs(ground - layout.heightAt(x, gz)) > 0.35) continue;
          const eyeY = ground + PLAYER.eyeHeight;

          for (const target of aimPoints) {
            const dist = Math.hypot(x - target.x, eyeY - target.y, gz - target.z);
            if (dist < 0.35 || dist > reach - 0.05) continue;
            camera.position.set(x, eyeY, gz);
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
    }

    expect(picked, `item "${item.prompt()}" (${item.object.name}) was not reachable`).toBe(true);
  }

  scene.dispose();
});

test('every interactable mesh owns its material', () => {
  const layout = createSeasideLayout(SEASIDE.seed);
  const props = createSeasideProps(layout);
  const itemMats = new Map<THREE.Material, number>();
  const itemMeshes = new Set<THREE.Mesh>();

  props.interactables.forEach((item, idx) => {
    item.object.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.name === 'outline') return;
      itemMeshes.add(m);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        const prev = itemMats.get(mat);
        expect(prev === undefined || prev === idx, `material shared between interactables ${prev} and ${idx}`).toBe(true);
        itemMats.set(mat, idx);
      }
    });
  });

  props.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'outline' || itemMeshes.has(m)) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      expect(itemMats.has(mat), 'interactable material shared with a static mesh').toBe(false);
    }
  });

  props.dispose();
});

test('the whole seaside stays within budget after adding props', async () => {
  const scene = new SeasideScene();
  await scene.load(makeCtx());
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
  expect(drawCalls).toBeLessThanOrEqual(SEASIDE.maxDrawCalls);
  expect(triangles).toBeLessThanOrEqual(SEASIDE.maxTriangles);
  scene.dispose();
});
