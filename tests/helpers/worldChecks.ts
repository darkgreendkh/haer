import * as THREE from 'three';
import { expect, vi } from 'vitest';
import { INTERACT, PLAYER, PORTAL } from '../../src/config';
import type { GameScene, SceneContext } from '../../src/core/GameScene';
import { InteractionSystem } from '../../src/interact/InteractionSystem';
import type { Interactable } from '../../src/interact/Interactable';
import type { PlayerController } from '../../src/player/PlayerController';
import type { HeightFn } from '../../src/scenes/grassland/terrain';
import type { WorldLayout } from '../../src/scenes/world/types';

/** A scene context with no renderer, nothing resident and an immediate yieldFrame; override what a test needs. */
export function makeCtx(overrides?: Partial<SceneContext>): SceneContext {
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
    ...overrides,
  };
}

/**
 * Visible meshes and points (one draw call each: fireflies, rain drops, bursts, drift), the meshes' triangles, and the
 * shadow-casting lights under `root`.
 */
export function sceneBudget(root: THREE.Object3D): { drawCalls: number; triangles: number; shadowLights: number } {
  let drawCalls = 0;
  let triangles = 0;
  let shadowLights = 0;
  root.traverse((o) => {
    if ((o as THREE.Light).isLight && (o as THREE.Light).castShadow) shadowLights++;
    if ((o as THREE.Points).isPoints) {
      if (o.visible) drawCalls++;
      return;
    }
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    drawCalls++;
    const idx = m.geometry.index;
    const count = idx ? idx.count : (m.geometry.getAttribute('position')?.count ?? 0);
    triangles += count / 3;
  });
  return { drawCalls, triangles, shadowLights };
}

/** Every light under `root` as [type, visible], in traversal order. */
export function lightSnapshot(root: THREE.Object3D): Array<[string, boolean]> {
  const out: Array<[string, boolean]> = [];
  root.traverse((o) => {
    if ((o as THREE.Light).isLight) out.push([o.type, o.visible]);
  });
  return out;
}

/**
 * A fixed pure-CPU workload: ~4 ms on the development machine when nothing else runs. Timed around every measured
 * load so a stage's time can be read against how much CPU this worker is actually getting right then.
 */
function referenceWork(): number {
  let x = 0;
  const a = new Float64Array(4096);
  for (let k = 0; k < 100; k++) {
    for (let i = 0; i < 4096; i++) {
      a[i] = Math.sin(a[i] + i * 0.001 + k) * 0.5 + x * 1e-9;
      x += a[i];
    }
  }
  return x;
}

/** referenceWork's time on an idle development machine (measured 3.9-4.1 ms). */
const REFERENCE_QUIET_MS = 4;

/** How much slower than idle this worker runs right now (never below 1: a fast machine does not tighten the gate). */
function loadSlowdown(): number {
  const times: number[] = [];
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    referenceWork();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return Math.max(1, times[1] / REFERENCE_QUIET_MS);
}

/**
 * Loads a fresh scene once untimed (warm-up: JIT, module-level caches) and then `runs` more times, timing the
 * synchronous work between yieldFrame calls (the last entry runs from the last yield to the end of load). Returns
 * the per-stage minimum, in idle-machine milliseconds.
 *
 * Two kinds of noise are removed. A scheduling spike from parallel workers lands on a random stage of a random run
 * (measured: 20-70 ms spikes, never the same stage twice), so the minimum over several runs discards it. A whole
 * suite running at once can also starve this worker for seconds, slowing every run alike; each run is therefore
 * divided by the slowdown of a fixed reference workload timed just before and after it. A genuinely heavy stage
 * stays heavy after both.
 */
export async function stageDurations(make: () => GameScene, runs = 3): Promise<number[]> {
  const measure = async (): Promise<number[]> => {
    const stamps: number[] = [performance.now()];
    const scene = make();
    await scene.load(makeCtx({
      yieldFrame: async () => {
        stamps.push(performance.now());
      },
    }));
    stamps.push(performance.now());
    scene.dispose();
    const out: number[] = [];
    for (let i = 1; i < stamps.length; i++) out.push(stamps[i] - stamps[i - 1]);
    return out;
  };
  // Warm-up, discarded. This hides first-visit JIT and module-setup cost on purpose: the 30 ms gate the world tests
  // apply is a smoke test for the ~8 ms per-stage browser target, not a measurement of a cold first load.
  await measure();
  referenceWork();
  const all: number[][] = [];
  for (let r = 0; r < runs; r++) {
    const before = loadSlowdown();
    const run = await measure();
    const slowdown = Math.min(before, loadSlowdown());
    all.push(run.map((ms) => ms / slowdown));
  }
  return all[0].map((_, i) => Math.min(...all.map((run) => run[i] ?? Infinity)));
}

/** Disposes a loaded scene and checks every geometry, material, the directional light and the physics world are freed. */
export function expectDisposesEverything(scene: GameScene): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  let dirLight: THREE.DirectionalLight | undefined;
  scene.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      geos.add(m.geometry);
      for (const x of Array.isArray(m.material) ? m.material : [m.material]) mats.add(x);
    }
    if ((o as THREE.DirectionalLight).isDirectionalLight) dirLight = o as THREE.DirectionalLight;
  });
  const phys = scene.physics;
  const geoDisposed = new Set<unknown>();
  const matDisposed = new Set<unknown>();
  for (const g of geos) g.addEventListener('dispose', () => geoDisposed.add(g));
  for (const m of mats) m.addEventListener('dispose', () => matDisposed.add(m));
  const lightSpy = dirLight ? vi.spyOn(dirLight, 'dispose') : undefined;

  scene.dispose();
  expect(geos.size).toBeGreaterThan(5);
  expect(geoDisposed.size).toBe(geos.size);
  expect(matDisposed.size).toBe(mats.size);
  if (lightSpy) expect(lightSpy).toHaveBeenCalled();
  expect(phys.disposed).toBe(true);
}

/** A rectangle of standing points sampled every `step` metres. */
export interface Zone { x0: number; x1: number; z0: number; z1: number; step: number }

/**
 * Whether `item` can be picked from some standing point in `zones` (on ground matching `heightAt`), within its
 * reach and unoccluded, aiming at its bounding-box centre and each visible mesh's centre. Call after load.
 */
export function isReachable(scene: GameScene, item: Interactable, zones: Zone[], heightAt: HeightFn): boolean {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 200);
  scene.scene.updateMatrixWorld(true);
  const sys = new InteractionSystem({ setPrompt: () => {} });
  const interactables = scene.interactables ?? [];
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
  for (const z of zones) {
    for (let x = z.x0; x <= z.x1; x += z.step) {
      for (let gz = z.z0; gz <= z.z1; gz += z.step) {
        const ground = scene.physics.castRayDown(x, gz, heightAt(x, gz) + 2.0);
        if (ground === null || Math.abs(ground - heightAt(x, gz)) > 0.35) continue;
        const eyeY = ground + PLAYER.eyeHeight;
        for (const target of aimPoints) {
          const dist = Math.hypot(x - target.x, eyeY - target.y, gz - target.z);
          if (dist < 0.35 || dist > reach - 0.05) continue;
          camera.position.set(x, eyeY, gz);
          camera.lookAt(target);
          camera.updateMatrixWorld(true);
          if (sys.update(camera, scene.physics, interactables, false, true) === item) return true;
        }
      }
    }
  }
  return false;
}

/**
 * Every interactable with a prompt can be picked from some standing point in `zones` (see isReachable); `only`
 * limits the check to some of them. Call after load.
 */
export function expectReachable(scene: GameScene, zones: Zone[], heightAt: HeightFn,
  only?: (item: Interactable) => boolean): void {
  for (const item of scene.interactables ?? []) {
    if (item.prompt() === null || (only && !only(item))) continue;
    expect(isReachable(scene, item, zones, heightAt), `item "${item.prompt()}" (${item.object.name}) was not reachable`).toBe(true);
  }
}

/** World point at door-local (lx, ly, lz); local +Z points through the doorway, away from the scene. */
function doorPoint(layout: WorldLayout, lx: number, ly: number, lz: number): THREE.Vector3 {
  const [rx, ry, rz] = layout.returnDoor.position;
  const r = layout.returnDoor.rotY;
  return new THREE.Vector3(rx + lx * Math.cos(r) + lz * Math.sin(r), ry + ly, rz - lx * Math.sin(r) + lz * Math.cos(r));
}

/**
 * Layout sanity shared by every world: the return door stands on the ground with no untilted collider in its
 * doorway, and every path starts at the 'magic-door' spawn, stays inside the playable half-extents and is never
 * steeper than `maxSlopeDeg` (sampled every 0.5 m).
 */
export function expectWorldLayout(layout: WorldLayout, maxSlopeDeg: number, halfX: number, halfZ: number): void {
  const [rx, ry, rz] = layout.returnDoor.position;
  expect(ry, 'return door on the ground').toBeCloseTo(layout.heightAt(rx, rz), 3);

  // No collider occupies the doorway 0.4 m behind the threshold (across 90% of the door width, at mid height).
  const blocked = layout.colliders.some((c) => {
    if (c.tiltX) return false;
    const [cx, cy, cz] = c.center;
    const [sx, sy, sz] = c.size;
    const cr = c.rotY ?? 0;
    for (let k = -10; k <= 10; k++) {
      const p = doorPoint(layout, (k / 10) * PORTAL.doorWidth * 0.45, PORTAL.doorHeight * 0.5, 0.4);
      const dx = p.x - cx;
      const dz = p.z - cz;
      const lx = dx * Math.cos(cr) - dz * Math.sin(cr);
      const lz = dx * Math.sin(cr) + dz * Math.cos(cr);
      if (Math.abs(lx) < sx / 2 && Math.abs(p.y - cy) < sy / 2 && Math.abs(lz) < sz / 2) return true;
    }
    return false;
  });
  expect(blocked, 'a collider blocks the return doorway').toBe(false);

  const spawn = doorPoint(layout, 0, 0, -1.5);
  const maxTan = Math.tan((maxSlopeDeg * Math.PI) / 180);
  for (const [name, pts] of Object.entries(layout.paths)) {
    expect(pts.length, name).toBeGreaterThanOrEqual(2);
    expect(pts[0][0], `${name} start x`).toBeCloseTo(spawn.x, 2);
    expect(pts[0][1], `${name} start y`).toBeCloseTo(spawn.y, 2);
    expect(pts[0][2], `${name} start z`).toBeCloseTo(spawn.z, 2);
    for (const [x, , z] of pts) {
      expect(Math.abs(x), `${name} x=${x}`).toBeLessThanOrEqual(halfX);
      expect(Math.abs(z), `${name} z=${z}`).toBeLessThanOrEqual(halfZ);
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, , z0] = pts[i];
      const [x1, , z1] = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5));
      for (let s = 0; s < steps; s++) {
        const ax = x0 + ((x1 - x0) * s) / steps;
        const az = z0 + ((z1 - z0) * s) / steps;
        const bx = x0 + ((x1 - x0) * (s + 1)) / steps;
        const bz = z0 + ((z1 - z0) * (s + 1)) / steps;
        const stepDist = Math.hypot(bx - ax, bz - az);
        const dy = Math.abs(layout.heightAt(bx, bz) - layout.heightAt(ax, az));
        const slopeDeg = (Math.atan2(dy, stepDist) * 180) / Math.PI;
        expect(dy / stepDist, `${name} seg ${i} step ${s}: ${slopeDeg.toFixed(1)} deg`).toBeLessThanOrEqual(maxTan + 1e-4);
      }
    }
  }
}

/** Runs and jumps straight ahead for `seconds`, stepping physics and the scene at 60 Hz; `check` sees the feet every frame. */
export function holdForward(
  scene: GameScene,
  player: PlayerController,
  seconds: number,
  check: (feet: THREE.Vector3) => void,
): void {
  const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 1000);
  const dt = 1 / 60;
  let elapsed = 0;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    player.update(dt, { forward: 1, right: 0, run: true, jump: true }, { dx: 0, dy: 0 }, true);
    scene.physics.step(dt);
    elapsed += dt;
    scene.update({ dt, elapsed, player: player.position, camera });
    check(player.position);
  }
}
