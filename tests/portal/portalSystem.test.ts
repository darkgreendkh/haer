import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { PLAYER, PORTAL } from '../../src/config';
import type { FrameContext, GameScene, SceneContext } from '../../src/core/GameScene';
import { SceneManager } from '../../src/core/SceneManager';
import { PhysicsWorld, initPhysics } from '../../src/physics/PhysicsWorld';
import { PlayerController } from '../../src/player/PlayerController';
import type { Portal, PortalLink } from '../../src/portal/Portal';
import { mapSpawn } from '../../src/portal/portalMath';
import { PortalSystem, type PortalRenderer } from '../../src/portal/PortalSystem';
import { createPortalSurface } from '../../src/portal/surface';

beforeAll(async () => {
  await initPhysics();
});

interface FakePortal extends Portal {
  openness: number;
  target: PortalLink | null;
  mirrored: number[];
}

function makePortal(id: string, pos: [number, number, number], rotY: number, target: PortalLink | null): FakePortal {
  const anchor = new THREE.Object3D();
  anchor.position.set(...pos);
  anchor.rotation.y = rotY;
  const surface = createPortalSurface(PORTAL.doorWidth, PORTAL.doorHeight, PORTAL.surfaceDepth);
  anchor.add(surface);
  anchor.updateMatrixWorld(true);
  const p: FakePortal = {
    id,
    anchor,
    surface,
    openness: 1,
    target,
    mirrored: [],
    link: () => p.target,
    mirror: (o: number) => {
      p.openness = o;
      p.mirrored.push(o);
    },
  };
  return p;
}

function makeFakeScene(id: string, portal: FakePortal, withPhysics = false) {
  const scene = new THREE.Scene();
  scene.add(portal.anchor);
  const updates: FrameContext[] = [];
  let physics: PhysicsWorld | null = null;
  const gs: GameScene = {
    id,
    scene,
    get physics() { return physics!; },
    portals: [portal],
    load: async () => {
      if (withPhysics) {
        physics = new PhysicsWorld();
        physics.addBox(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(100, 0.5, 100));
      }
    },
    getSpawn: () => ({ position: new THREE.Vector3(0, 0, 0), yaw: 0 }),
    update: (f) => {
      updates.push({
        dt: f.dt,
        elapsed: f.elapsed,
        player: f.player.clone(),
        camera: f.camera,
        remote: f.remote,
      });
    },
    dispose: () => {
      physics?.dispose();
    },
  };
  return { gs, portal, updates };
}

function makeFakeRenderer() {
  let target: THREE.WebGLRenderTarget | null = null;
  const calls: Array<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    camPos: THREE.Vector3;
    fov: number;
    aspect: number;
    target: THREE.WebGLRenderTarget | null;
    onRender?: () => void;
  }> = [];
  let hook: (() => void) | null = null;
  const renderer: PortalRenderer = {
    setRenderTarget(t) { target = t; },
    getRenderTarget() { return target; },
    render(scene, camera) {
      hook?.();
      const persp = camera as THREE.PerspectiveCamera;
      calls.push({
        scene,
        camera: persp,
        camPos: persp.getWorldPosition(new THREE.Vector3()),
        fov: persp.fov,
        aspect: persp.aspect,
        target,
      });
    },
  };
  return {
    renderer,
    calls,
    setHook(fn: (() => void) | null) { hook = fn; },
  };
}

describe('PortalSystem', () => {
  test('an open, visible portal renders the far scene once, through the mapped camera, then restores the target', () => {
    const pA = makePortal('magic-door', [7.3, 0, -0.3], Math.PI / 2, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [5, 3, 40], 0, { sceneId: 'a', portalId: 'magic-door' });
    const a = makeFakeScene('a', pA);
    const b = makeFakeScene('b', pB);
    const resident = (id: string) => (id === 'a' ? a.gs : id === 'b' ? b.gs : null);

    const { renderer, calls } = makeFakeRenderer();
    const origTarget = new THREE.WebGLRenderTarget(10, 10);
    renderer.setRenderTarget(origTarget);

    const sys = new PortalSystem(renderer);
    sys.setSize(1280, 720, 1);

    // Camera 3 m in front of A (local z = -3) at eye height, looking at A
    const feet = new THREE.Vector3(0, 0, -3).applyMatrix4(pA.anchor.matrixWorld);
    const cam = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 500);
    cam.position.set(feet.x, feet.y + PLAYER.eyeHeight, feet.z);
    cam.lookAt(pA.anchor.position.x, pA.anchor.position.y + 1.2, pA.anchor.position.z);
    cam.updateMatrixWorld(true);

    sys.render(a.gs, cam, resident);

    expect(calls).toHaveLength(1);
    expect(calls[0].scene).toBe(b.gs.scene);
    expect(calls[0].target).not.toBeNull();
    expect(calls[0].target).not.toBe(origTarget);
    expect(calls[0].fov).toBe(cam.fov);
    expect(calls[0].aspect).toBeCloseTo(cam.aspect, 6);

    const expectedFeet = mapSpawn(feet, -Math.PI / 2, pA.anchor, pB.anchor).position;
    expect(calls[0].camPos.x).toBeCloseTo(expectedFeet.x, 4);
    expect(calls[0].camPos.y).toBeCloseTo(expectedFeet.y + PLAYER.eyeHeight, 4);
    expect(calls[0].camPos.z).toBeCloseTo(expectedFeet.z, 4);

    expect(renderer.getRenderTarget()).toBe(origTarget);
    expect(pA.surface.visible).toBe(true);

    origTarget.dispose();
    sys.dispose();
  });

  test('nothing renders when the door is shut, the far scene is not ready, the doorway is off-screen or too far', () => {
    const pA = makePortal('magic-door', [0, 0, 0], 0, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [0, 0, 20], 0, { sceneId: 'a', portalId: 'magic-door' });
    const a = makeFakeScene('a', pA);
    const b = makeFakeScene('b', pB);
    let farReady = true;
    const resident = (id: string) => (id === 'a' ? a.gs : id === 'b' && farReady ? b.gs : null);

    const { renderer, calls } = makeFakeRenderer();
    const sys = new PortalSystem(renderer);
    sys.setSize(800, 600, 1);

    const cam = new THREE.PerspectiveCamera(70, 4 / 3, 0.05, 500);
    const faceDoor = (z: number) => {
      cam.position.set(0, 1.6, z);
      cam.lookAt(0, 1.2, 0);
      cam.updateMatrixWorld(true);
    };

    // 1. Door shut
    pA.openness = 0;
    faceDoor(-3);
    sys.render(a.gs, cam, resident);
    expect(calls).toHaveLength(0);
    expect(pA.surface.visible).toBe(false);

    // 2. Far scene not ready
    pA.openness = 1;
    farReady = false;
    sys.render(a.gs, cam, resident);
    expect(calls).toHaveLength(0);
    expect(pA.surface.visible).toBe(false);

    // 3. Doorway off-screen (camera facing away)
    farReady = true;
    cam.position.set(0, 1.6, -3);
    cam.lookAt(0, 1.6, -20);
    cam.updateMatrixWorld(true);
    sys.render(a.gs, cam, resident);
    expect(calls).toHaveLength(0);
    expect(pA.surface.visible).toBe(false);

    // 4. Too far (> PORTAL.maxRenderDistance)
    faceDoor(-(PORTAL.maxRenderDistance + 5));
    sys.render(a.gs, cam, resident);
    expect(calls).toHaveLength(0);
    expect(pA.surface.visible).toBe(false);

    sys.dispose();
  });

  test('the far portal surface is hidden while rendering it (no recursion)', () => {
    const pA = makePortal('magic-door', [0, 0, 0], 0, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [0, 0, 20], 0, { sceneId: 'a', portalId: 'magic-door' });
    const a = makeFakeScene('a', pA);
    const b = makeFakeScene('b', pB);
    const resident = (id: string) => (id === 'a' ? a.gs : id === 'b' ? b.gs : null);

    pB.surface.visible = true;
    let visibleDuringRender: boolean | null = null;
    const { renderer } = makeFakeRenderer();
    const { renderer: r2, setHook } = makeFakeRenderer();
    void renderer;
    setHook(() => { visibleDuringRender = pB.surface.visible; });

    const sys = new PortalSystem(r2);
    sys.setSize(800, 600, 1);
    const cam = new THREE.PerspectiveCamera(70, 4 / 3, 0.05, 500);
    cam.position.set(0, 1.6, -3);
    cam.lookAt(0, 1.2, 0);
    cam.updateMatrixWorld(true);

    sys.render(a.gs, cam, resident);
    expect(visibleDuringRender).toBe(false);
    expect(pB.surface.visible).toBe(true);

    sys.dispose();
  });

  test('updateRemote mirrors the far door and updates the far scene with mapped feet', () => {
    const pA = makePortal('magic-door', [7.3, 0, -0.3], Math.PI / 2, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [5, 3, 40], 0, { sceneId: 'a', portalId: 'magic-door' });
    pA.openness = 0.4;
    pB.openness = 0;
    const a = makeFakeScene('a', pA);
    const b = makeFakeScene('b', pB);
    const resident = (id: string) => (id === 'a' ? a.gs : id === 'b' ? b.gs : null);

    const { renderer } = makeFakeRenderer();
    const sys = new PortalSystem(renderer);
    const feet = new THREE.Vector3(0.2, 0, -2).applyMatrix4(pA.anchor.matrixWorld);
    const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 500);
    cam.position.set(feet.x, feet.y + PLAYER.eyeHeight, feet.z);
    cam.updateMatrixWorld(true);

    sys.updateRemote(a.gs, { dt: 1 / 60, elapsed: 4.5, player: feet, camera: cam }, resident);

    expect(pB.openness).toBeCloseTo(0.4, 6);
    expect(b.updates).toHaveLength(1);
    expect(b.updates[0].dt).toBeCloseTo(1 / 60, 6);
    expect(b.updates[0].elapsed).toBeCloseTo(4.5, 6);
    const expected = mapSpawn(feet, 0, pA.anchor, pB.anchor).position;
    expect(b.updates[0].player.x).toBeCloseTo(expected.x, 4);
    expect(b.updates[0].player.y).toBeCloseTo(expected.y, 4);
    expect(b.updates[0].player.z).toBeCloseTo(expected.z, 4);
    // The far scene is told the player is not in it (its feet are the mapped hall feet).
    expect(b.updates[0].remote).toBe(true);

    sys.dispose();
  });

  test('walking back and forth swaps once per crossing and never twice in one frame', async () => {
    const pA = makePortal('magic-door', [5, 0, 0], Math.PI / 2, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [10, 0, 20], 0, { sceneId: 'a', portalId: 'magic-door' });
    const a = makeFakeScene('a', pA, true);
    const b = makeFakeScene('b', pB, true);

    const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 500);
    const player = new PlayerController(cam);
    let swapCount = 0;

    const mgr = new SceneManager({
      fader: { out: async () => {}, in: async () => {}, showMessage: () => {} },
      context: {} as SceneContext,
      onEnter: (scene, spawn) => { player.attach(scene.physics, spawn); },
      onSwap: (scene, at, portalId) => {
        swapCount++;
        player.transfer(scene.physics, at, scene.getSpawn(portalId));
      },
    });
    mgr.register('a', () => a.gs);
    mgr.register('b', () => b.gs);

    await mgr.goTo('a');
    await mgr.preload('b');

    const { renderer } = makeFakeRenderer();
    const portals = new PortalSystem(renderer);
    const resident = (id: string) => mgr.resident(id);

    // Place player 1 m in front of A, facing +X (yaw = -pi/2), pitch up slightly
    const startA = new THREE.Vector3(0, 0, -1).applyMatrix4(pA.anchor.matrixWorld);
    player.teleport(startA, -Math.PI / 2);
    player.update(1 / 60, { forward: 0, right: 0, run: false, jump: false }, { dx: 0, dy: -120 }, true);
    mgr.current!.physics.step(1 / 60);
    const initialPitch = player.pitch;
    expect(initialPitch).toBeGreaterThan(0.1);
    portals.resetCrossing(player.position);

    const walkThrough = (expectedTarget: string) => {
      const swapsBefore = swapCount;
      let swapped = false;
      for (let i = 0; i < 60 && !swapped; i++) {
        player.update(1 / 60, { forward: 1, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
        mgr.current!.physics.step(1 / 60);
        const crossing = portals.checkCrossing(mgr.current!, player.position, player.yaw, resident);
        if (crossing) {
          expect(mgr.swap(crossing.sceneId, crossing.at, crossing.portalId)).toBe(true);
          portals.resetCrossing(player.position);
          // Second check in the same frame must not swap again
          expect(portals.checkCrossing(mgr.current!, player.position, player.yaw, resident)).toBeNull();
          swapped = true;
        }
      }
      expect(swapped).toBe(true);
      expect(swapCount).toBe(swapsBefore + 1);
      expect(mgr.current!.id).toBe(expectedTarget);
      expect(player.pitch).toBeCloseTo(initialPitch, 6);
    };

    const turnAround = () => {
      // Walk a little further clear of threshold, then turn 180°
      for (let i = 0; i < 15; i++) {
        player.update(1 / 60, { forward: 1, right: 0, run: false, jump: false }, { dx: 0, dy: 0 }, true);
        mgr.current!.physics.step(1 / 60);
        portals.checkCrossing(mgr.current!, player.position, player.yaw, resident);
      }
      // Turn 180 deg via look dx (yaw -= dx * mouseSensitivity)
      const dx180 = Math.PI / PLAYER.mouseSensitivity;
      player.update(1 / 60, { forward: 0, right: 0, run: false, jump: false }, { dx: dx180, dy: 0 }, true);
      mgr.current!.physics.step(1 / 60);
      portals.checkCrossing(mgr.current!, player.position, player.yaw, resident);
    };

    // Walk back and forth 3 round trips = 6 swaps
    for (let round = 0; round < 3; round++) {
      walkThrough('b');
      turnAround();
      walkThrough('a');
      if (round < 2) turnAround();
    }
    expect(swapCount).toBe(6);

    portals.dispose();
    a.gs.dispose();
    b.gs.dispose();
  });

  test('closing the near door shuts the far door all the way, not just to its last mirrored gap', () => {
    const pA = makePortal('magic-door', [7.3, 0, -0.3], Math.PI / 2, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [5, 3, 40], 0, { sceneId: 'a', portalId: 'magic-door' });
    const a = makeFakeScene('a', pA);
    const b = makeFakeScene('b', pB);
    const resident = (id: string) => (id === 'a' ? a.gs : id === 'b' ? b.gs : null);
    const sys = new PortalSystem(makeFakeRenderer().renderer);
    const cam = new THREE.PerspectiveCamera(70, 1, 0.05, 500);
    const frame = { dt: 1 / 60, elapsed: 0, player: new THREE.Vector3(5, 0, -0.3), camera: cam };

    pA.openness = 0.02; // last frame before the near door finishes closing
    sys.updateRemote(a.gs, frame, resident);
    expect(pB.openness).toBeCloseTo(0.02, 6);

    pA.openness = 0; // fully shut: the far door must follow
    sys.updateRemote(a.gs, frame, resident);
    expect(pB.openness).toBe(0);
    expect(b.updates).toHaveLength(1); // a shut doorway shows nothing, so the far scene is not ticked

    const mirrorsSoFar = pB.mirrored.length;
    sys.updateRemote(a.gs, frame, resident);
    expect(pB.mirrored).toHaveLength(mirrorsSoFar); // already shut: no repeated mirror calls

    sys.dispose();
  });

  test('stepping back and forth over a threshold reuses doorway render targets instead of reallocating', () => {
    const pA = makePortal('magic-door', [0, 0, 0], 0, { sceneId: 'b', portalId: 'magic-door' });
    const pB = makePortal('magic-door', [0, 0, 20], Math.PI, { sceneId: 'a', portalId: 'magic-door' });
    const a = makeFakeScene('a', pA);
    const b = makeFakeScene('b', pB);
    const resident = (id: string) => (id === 'a' ? a.gs : id === 'b' ? b.gs : null);
    const { renderer, calls } = makeFakeRenderer();
    const sys = new PortalSystem(renderer);
    sys.setSize(800, 600, 1);

    const camA = new THREE.PerspectiveCamera(70, 4 / 3, 0.05, 500);
    camA.position.set(0, 1.6, -3);
    camA.lookAt(0, 1.2, 0);
    camA.updateMatrixWorld(true);
    const camB = new THREE.PerspectiveCamera(70, 4 / 3, 0.05, 500);
    camB.position.set(0, 1.6, 23);
    camB.lookAt(0, 1.2, 20);
    camB.updateMatrixWorld(true);

    const seen = new Set<THREE.WebGLRenderTarget>();
    for (let i = 0; i < 6; i++) {
      const [cur, cam] = i % 2 === 0 ? [a.gs, camA] : [b.gs, camB];
      sys.render(cur, cam, resident);
      seen.add(calls[calls.length - 1].target!);
    }
    expect(calls).toHaveLength(6);
    expect(seen.size).toBeLessThanOrEqual(2);

    sys.dispose();
  });
});
