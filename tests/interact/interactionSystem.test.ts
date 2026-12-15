import * as THREE from 'three';
import { beforeAll, expect, test } from 'vitest';
import { INTERACT } from '../../src/config';
import type { Interactable } from '../../src/interact/Interactable';
import { InteractionSystem } from '../../src/interact/InteractionSystem';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';

beforeAll(async () => {
  await initPhysics();
});

interface TestItem extends Interactable {
  calls: number;
  promptText: string | null;
  material: THREE.MeshToonMaterial;
}

function makeItem(z: number, promptText: string | null = '翻开书', reach?: number): TestItem {
  const material = new THREE.MeshToonMaterial({ color: 0xccaa88, emissive: 0x112233, emissiveIntensity: 0.05 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), material);
  mesh.position.set(0, 0, z);
  mesh.updateMatrixWorld(true);
  const item: TestItem = {
    object: mesh,
    calls: 0,
    promptText,
    material,
    reach,
    prompt: () => item.promptText,
    interact: () => { item.calls++; },
  };
  return item;
}

function makeCamera(): THREE.PerspectiveCamera {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  cam.position.set(0, 0, 0);
  cam.lookAt(0, 0, -1);
  cam.updateMatrixWorld(true);
  return cam;
}

test('picks the nearest item within reach and calls interact when pressed', () => {
  const prompts: Array<string | null> = [];
  const sys = new InteractionSystem({ setPrompt: (t) => prompts.push(t) });
  const physics = new PhysicsWorld();
  const camera = makeCamera();
  const A = makeItem(-1.5, '翻开书');
  const B = makeItem(-2.0, '开灯');
  const C = makeItem(-3.0, '太远');

  expect(sys.update(camera, physics, [B, A, C], false, true)).toBe(A);
  expect(prompts.at(-1)).toBe('翻开书');
  sys.update(camera, physics, [B, A, C], true, true);
  expect(A.calls).toBe(1);
  expect(B.calls).toBe(0);
  physics.dispose();
});

test('occluded items are not picked', () => {
  const prompts: Array<string | null> = [];
  const sys = new InteractionSystem({ setPrompt: (t) => prompts.push(t) });
  const physics = new PhysicsWorld();
  const camera = makeCamera();
  const A = makeItem(-1.5, '翻开书');

  physics.addBox({ x: 0, y: 0, z: -1 }, { x: 1, y: 1, z: 0.05 });
  expect(sys.update(camera, physics, [A], true, true)).toBeNull();
  expect(A.calls).toBe(0);
  expect(prompts.at(-1)).toBeNull();
  physics.dispose();
});

test('an item whose own collider sits at the hit point is still picked', () => {
  const prompts: Array<string | null> = [];
  const sys = new InteractionSystem({ setPrompt: (t) => prompts.push(t) });
  const physics = new PhysicsWorld();
  const camera = makeCamera();
  const A = makeItem(-1.5, '翻开书');

  physics.addBox({ x: 0, y: 0, z: -1.6 }, { x: 0.3, y: 0.3, z: 0.1 });
  expect(sys.update(camera, physics, [A], false, true)).toBe(A);
  physics.dispose();
});

test('highlight is applied to the picked item and restored when it is left', () => {
  const sys = new InteractionSystem({ setPrompt: () => {} });
  const physics = new PhysicsWorld();
  const camera = makeCamera();
  const A = makeItem(-1.5, '翻开书');
  const originalHex = A.material.emissive.getHex();
  const originalIntensity = A.material.emissiveIntensity;

  sys.update(camera, physics, [A], false, true);
  expect(A.material.emissive.getHex()).toBe(INTERACT.highlightColor);
  expect(A.material.emissiveIntensity).toBeCloseTo(INTERACT.highlightIntensity);

  sys.update(camera, physics, [], false, true);
  expect(A.material.emissive.getHex()).toBe(originalHex);
  expect(A.material.emissiveIntensity).toBeCloseTo(originalIntensity);
  physics.dispose();
});

test('nothing happens while disabled', () => {
  const prompts: Array<string | null> = [];
  const sys = new InteractionSystem({ setPrompt: (t) => prompts.push(t) });
  const physics = new PhysicsWorld();
  const camera = makeCamera();
  const A = makeItem(-1.5, '翻开书');

  expect(sys.update(camera, physics, [A], true, false)).toBeNull();
  expect(A.calls).toBe(0);
  expect(prompts.at(-1)).toBeNull();
  physics.dispose();
});

test('items whose prompt is null are skipped', () => {
  const sys = new InteractionSystem({ setPrompt: () => {} });
  const physics = new PhysicsWorld();
  const camera = makeCamera();
  const A = makeItem(-1.5, null);
  const B = makeItem(-2.0, '开灯');

  expect(sys.update(camera, physics, [A, B], true, true)).toBe(B);
  expect(A.calls).toBe(0);
  expect(B.calls).toBe(1);
  physics.dispose();
});

test('an invisible guard collider does not occlude an item behind it, but a normal collider does', () => {
  const sys = new InteractionSystem({ setPrompt: () => {} });
  const camera = makeCamera();
  const A = makeItem(-1.5, '翻开书');

  const guarded = new PhysicsWorld();
  guarded.addBox({ x: 0, y: 0, z: -1 }, { x: 1, y: 1, z: 0.05 }, 0, 0, { guard: true });
  expect(sys.update(camera, guarded, [A], true, true)).toBe(A);
  expect(A.calls).toBe(1);
  guarded.dispose();

  const walled = new PhysicsWorld();
  walled.addBox({ x: 0, y: 0, z: -1 }, { x: 1, y: 1, z: 0.05 });
  expect(sys.update(camera, walled, [A], true, true)).toBeNull();
  expect(A.calls).toBe(1);
  walled.dispose();
});
