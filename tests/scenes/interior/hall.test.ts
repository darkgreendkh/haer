import * as THREE from 'three';
import { beforeEach, expect, test } from 'vitest';
import { FIRE, createHall } from '../../../src/scenes/interior/hall';
import { createLayout } from '../../../src/scenes/interior/layout';
import { WORLD_DIAL, magicDoorState } from '../../../src/scenes/interior/magicDoorState';

beforeEach(() => {
  magicDoorState.dial = 0;
});

function lightSnapshot(root: THREE.Object3D): Array<[string, boolean]> {
  const out: Array<[string, boolean]> = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push([o.type, o.visible]);
  });
  return out;
}

test('the hall has between 5 and 10 interactables', () => {
  const hall = createHall(createLayout());
  expect(hall.interactables.length).toBeGreaterThanOrEqual(5);
  expect(hall.interactables.length).toBeLessThanOrEqual(10);
  hall.dispose();
});

test('fire levels change only light intensity', () => {
  const scene = new THREE.Scene();
  const hall = createHall(createLayout());
  scene.add(hall.group);
  for (const l of hall.lights) scene.add(l);

  const fire = hall.interactables.find((it) => it.prompt() === '添柴');
  expect(fire).toBeDefined();
  const fireLight = hall.lights.find((l) => (l as THREE.PointLight).isPointLight) as THREE.PointLight;
  expect(fireLight).toBeDefined();
  expect(fireLight.castShadow).toBe(false);

  const before = lightSnapshot(scene);
  fire!.interact();
  hall.update(0.1, 0.1);
  expect(lightSnapshot(scene)).toEqual(before);
  expect(fireLight.intensity).toBeGreaterThan(FIRE.intensityPerLevel[1]);

  fire!.interact();
  hall.update(0.1, 0.2);
  expect(fire!.prompt()).toBe('火很旺了');
  expect(lightSnapshot(scene)).toEqual(before);
  hall.dispose();
});

test('the fire burns down one level per decay period but never goes out', () => {
  const hall = createHall(createLayout());
  const fire = hall.interactables.find((it) => it.prompt() === '添柴')!;
  const fireLight = hall.lights.find((l) => (l as THREE.PointLight).isPointLight) as THREE.PointLight;

  fire.interact();
  fire.interact();
  expect(fire.prompt()).toBe('火很旺了');

  // Advance 3 full decay periods -> decays back to level 1, never goes out
  for (let i = 0; i < 3; i++) {
    hall.update(FIRE.decaySeconds + 0.5, (i + 1) * FIRE.decaySeconds);
  }
  expect(fire.prompt()).toBe('添柴');
  expect(fireLight.intensity).toBeGreaterThan(FIRE.intensityPerLevel[1] * 0.7);
  expect(fireLight.intensity).toBeLessThan(FIRE.intensityPerLevel[2]);
  hall.dispose();
});

test('the dial cycles through the four worlds', () => {
  const hall = createHall(createLayout());
  const dial = hall.interactables.find((it) => it.prompt() === '转动转盘');
  expect(dial).toBeDefined();
  expect(WORLD_DIAL).toHaveLength(4);

  const seen: number[] = [];
  for (let i = 0; i < 4; i++) {
    dial!.interact();
    seen.push(magicDoorState.dial);
    hall.update(0.5, i * 0.5);
  }
  expect(seen).toEqual([1, 2, 3, 0]);
  expect(magicDoorState.dial).toBe(0);
  hall.dispose();
});

test('toggle prompts flip after interacting', () => {
  const hall = createHall(createLayout());
  const book = hall.interactables.find((it) => it.prompt() === '翻开书');
  expect(book).toBeDefined();
  book!.interact();
  for (let i = 0; i < 30; i++) hall.update(1 / 60, i / 60);
  expect(book!.prompt()).toBe('合上书');

  const lid = hall.interactables.find((it) => it.prompt() === '掀开锅盖');
  expect(lid).toBeDefined();
  lid!.interact();
  expect(lid!.prompt()).toBe('盖上锅盖');

  const chair = hall.interactables.find((it) => it.prompt() === '拉开椅子');
  expect(chair).toBeDefined();
  chair!.interact();
  expect(chair!.prompt()).toBe('推回椅子');
  hall.dispose();
});

test('every interactable mesh owns its material', () => {
  const hall = createHall(createLayout());
  const itemMats = new Map<THREE.Material, number>();
  const itemMeshes = new Set<THREE.Mesh>();

  hall.interactables.forEach((item, idx) => {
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

  // Also ensure none of those materials appear on any non-interactable static mesh
  hall.group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || m.name === 'outline' || itemMeshes.has(m)) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      expect(itemMats.has(mat), 'interactable material shared with a static mesh').toBe(false);
    }
  });
  hall.dispose();
});
