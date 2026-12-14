import * as THREE from 'three';
import { expect, test } from 'vitest';
import { CASTLE } from '../../../src/config';
import { Gait, solveTwoBone, type LegFrame } from '../../../src/scenes/grassland/castle/legs';

test('solveTwoBone keeps both bone lengths and bends toward the hint', () => {
  const hip = new THREE.Vector3(0, 7, 0), foot = new THREE.Vector3(2, 0, 0), k = new THREE.Vector3();
  solveTwoBone(hip, foot, 5, 5, new THREE.Vector3(1, 0, 0), k);
  expect(k.distanceTo(hip)).toBeCloseTo(5, 4); expect(k.distanceTo(foot)).toBeCloseTo(5, 4);
  expect(k.x).toBeGreaterThan(1);
});
test('solveTwoBone straightens toward an unreachable foot', () => {
  const hip = new THREE.Vector3(), foot = new THREE.Vector3(0, -20, 0), k = new THREE.Vector3();
  solveTwoBone(hip, foot, 5, 5, new THREE.Vector3(1, 0, 0), k);
  expect(k.x).toBeCloseTo(0, 4); expect(k.y).toBeCloseTo(-5, 4);
});
test('solveTwoBone handles a foot much closer than the bones (no NaN, knee pushed along hint)', () => {
  const k = new THREE.Vector3();
  for (const foot of [new THREE.Vector3(2.5, 0, 1), new THREE.Vector3(0, 2.4, 0), new THREE.Vector3(0, 0, 0)]) {
    solveTwoBone(new THREE.Vector3(0, 2.4, 0), foot, 5, 5, new THREE.Vector3(1, 0, 0), k);
    expect(Number.isFinite(k.x + k.y + k.z)).toBe(true);
  }
  solveTwoBone(new THREE.Vector3(0, 2.4, 0), new THREE.Vector3(2.5, 0, 1), 5, 5, new THREE.Vector3(1, 0, 0), k);
  expect(k.x).toBeGreaterThan(1.25);
});

const groundAt = (x: number, _z: number) => 0.1 * Math.sin(x);
const HIP = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => [sx * CASTLE.hipX, sz * CASTLE.hipZ]);   // LF RF LH RH (hull-local x, z)
const REST = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => [sx * CASTLE.restFootX, sz * CASTLE.restFootZ]);

// Castle starts at the origin heading +X (hull-local -Z maps to world +X, yaw = -PI/2).
// radius > 0: walks an arc turning toward +Z, heading changes every frame.
function walker(dt0 = 1 / 60, radius = 0) {
  const yAxis = new THREE.Vector3(0, 1, 0);
  let travelled = 0;
  const frames = (): LegFrame[] => {
    const a = radius > 0 ? travelled / radius : 0;
    const px = radius > 0 ? radius * Math.sin(a) : travelled, pz = radius > 0 ? radius * (1 - Math.cos(a)) : 0;
    const yaw = Math.atan2(-Math.cos(a), -Math.sin(a)); // local -Z -> heading (cos a, sin a)
    return HIP.map((h, i) => {
      const hip = new THREE.Vector3(h[0], 0, h[1]).applyAxisAngle(yAxis, yaw);
      const rest = new THREE.Vector3(REST[i][0], 0, REST[i][1]).applyAxisAngle(yAxis, yaw);
      hip.x += px; hip.z += pz; rest.x += px; rest.z += pz;
      hip.y = groundAt(px, pz) + CASTLE.hullBottomWalk;
      return { hip, rest };
    });
  };
  const legs = frames();
  const gait = new Gait(groundAt, legs);
  return {
    gait, legs: () => legs,
    step(speed: number, dt = dt0) {
      travelled += speed * dt;
      const f = frames();
      for (let i = 0; i < 4; i++) { legs[i].hip.copy(f[i].hip); legs[i].rest.copy(f[i].rest); }
      gait.update(dt, speed * dt, legs);
    },
  };
}
const swingingCount = (g: Gait) => [0, 1, 2, 3].filter((i) => g.isSwinging(i)).length;

for (const dt of [1 / 60, 0.1]) {
  const w0 = (CASTLE.walkSpeed);
  test(`at most one foot swings at a time and feet never go below ground (dt=${dt})`, () => {
    const w = walker(dt); let swung = false;
    for (let t = 0; w0 * t < 100; t += dt) {
      w.step(w0);
      expect(swingingCount(w.gait)).toBeLessThanOrEqual(1);
      if (swingingCount(w.gait) === 1) swung = true;
      for (const f of w.gait.feet) expect(f.y).toBeGreaterThanOrEqual(groundAt(f.x, f.z) - 1e-6);
    }
    expect(swung).toBe(true);
  });
  test(`planted feet do not slide (dt=${dt})`, () => {
    const w = walker(dt);
    let prev = w.gait.feet.map((f) => f.clone()), prevP = [0, 0, 0, 0];
    for (let t = 0; w0 * t < 100; t += dt) {
      w.step(w0);
      for (let i = 0; i < 4; i++) {
        const p = w.gait.swingProgress(i);
        if (p === 0 && prevP[i] === 0) expect(w.gait.feet[i].distanceTo(prev[i])).toBeLessThan(1e-9);
        prev[i].copy(w.gait.feet[i]); prevP[i] = p;
      }
    }
  });
  test(`feet stay within reach of their hips (dt=${dt})`, () => {
    const w = walker(dt);
    for (let t = 0; w0 * t < 100; t += dt) {
      w.step(w0);
      for (let i = 0; i < 4; i++)
        expect(w.gait.feet[i].distanceTo(w.legs()[i].hip)).toBeLessThanOrEqual(CASTLE.thighLength + CASTLE.shinLength);
    }
  });
}
test('feet advance with the castle (net travel matches distance)', () => {
  const w = walker();
  for (let t = 0; t < 60; t += 1 / 60) w.step(CASTLE.walkSpeed);
  // planted feet lag at most ~one stride behind rest and lead by at most stride/2 (+ a swing's worth of drift)
  for (let i = 0; i < 4; i++) {
    const off = w.gait.feet[i].x - w.legs()[i].rest.x;
    expect(off).toBeLessThan(CASTLE.stride / 2 + 0.2); expect(off).toBeGreaterThan(-CASTLE.stride * 0.4 - 0.2);
  }
});
for (const dt of [1 / 60, 0.1]) {
  test(`arc walk: reach, one swing at a time, landings near rest (dt=${dt})`, () => {
    const w = walker(dt, 40); const reach = CASTLE.thighLength + CASTLE.shinLength;
    const was = [false, false, false, false]; let landings = 0;
    for (let t = 0; CASTLE.walkSpeed * t < 100; t += dt) {
      w.step(CASTLE.walkSpeed);
      expect(swingingCount(w.gait)).toBeLessThanOrEqual(1);
      for (let i = 0; i < 4; i++) {
        const f = w.gait.feet[i], r = w.legs()[i].rest;
        expect(f.distanceTo(w.legs()[i].hip)).toBeLessThanOrEqual(reach);
        expect(f.y).toBeGreaterThanOrEqual(groundAt(f.x, f.z) - 1e-6);
        if (was[i] && !w.gait.isSwinging(i)) {
          landings++;
          expect(Math.hypot(f.x - r.x, f.z - r.z)).toBeLessThanOrEqual(CASTLE.stride / 2 + 0.2);
        }
        was[i] = w.gait.isSwinging(i);
      }
    }
    expect(landings).toBeGreaterThan(20);
  });
}
test('resuming walking mid-window does not make the foot jump or leave it airborne', () => {
  const w = walker();
  for (let t = 0; t < 1; t += 1 / 60) w.step(CASTLE.walkSpeed);
  for (let t = 0; t < 1; t += 1 / 60) w.step(0);
  expect(w.gait.allPlanted).toBe(true);
  const before = w.gait.feet.map((f) => f.clone());
  w.step(CASTLE.walkSpeed);
  w.gait.feet.forEach((f, i) => expect(f.distanceTo(before[i])).toBeLessThan(0.5));
});
test('survives a very long walk without losing precision', () => {
  const w = walker(0.1);
  for (let t = 0; t < 4000 / CASTLE.walkSpeed; t += 0.1) w.step(CASTLE.walkSpeed);
  for (const f of w.gait.feet) expect(Number.isFinite(f.x + f.y + f.z)).toBe(true);
  expect(swingingCount(w.gait)).toBeLessThanOrEqual(1);
  for (let i = 0; i < 4; i++) expect(w.gait.feet[i].distanceTo(w.legs()[i].hip)).toBeLessThanOrEqual(10);
});
test('settles all feet after stopping', () => {
  const w = walker(); let mid = false;
  for (let t = 0; t < 60 && !mid; t += 1 / 60) {
    w.step(CASTLE.walkSpeed);
    mid = [0, 1, 2, 3].some((i) => w.gait.swingProgress(i) > 0.4 && w.gait.swingProgress(i) < 0.6);
  }
  expect(mid).toBe(true); expect(w.gait.allPlanted).toBe(false);
  for (let t = 0; t < CASTLE.settleTime + 0.1; t += 1 / 60) w.step(0);
  expect(w.gait.allPlanted).toBe(true);
  for (const f of w.gait.feet) expect(Math.abs(f.y - groundAt(f.x, f.z))).toBeLessThan(1e-6);
  const before = w.gait.feet.map((f) => f.clone());
  for (let t = 0; t < 1; t += 1 / 60) w.step(0);
  w.gait.feet.forEach((f, i) => expect(f.distanceTo(before[i])).toBe(0));
});

function stopMidSwing(w: ReturnType<typeof walker>, lo = 0.5, hi = 0.7) {
  let mid = false;
  for (let t = 0; t < 60 && !mid; t += 1 / 60) {
    w.step(CASTLE.walkSpeed);
    mid = [0, 1, 2, 3].some((i) => w.gait.swingProgress(i) > lo && w.gait.swingProgress(i) < hi);
  }
  expect(mid).toBe(true);
}
function maxJump(w: ReturnType<typeof walker>, frames: number, speed: (n: number) => number) {
  let prev = w.gait.feet.map((f) => f.clone()), worst = 0;
  for (let n = 0; n < frames; n++) {
    w.step(speed(n));
    w.gait.feet.forEach((f, i) => { worst = Math.max(worst, f.distanceTo(prev[i])); prev[i].copy(f); });
  }
  return worst;
}
test('stopping mid-swing continues smoothly (no single-frame jump)', () => {
  const w = walker(); stopMidSwing(w);
  expect(maxJump(w, 60, () => 0)).toBeLessThan(0.3);
  expect(w.gait.allPlanted).toBe(true);
});
test('stopping mid-swing then resuming before settle completes does not pop', () => {
  const w = walker(); stopMidSwing(w);
  // stop for a few frames (settle not finished), then walk again
  expect(maxJump(w, 20, (n) => (n < 5 ? 0 : CASTLE.walkSpeed))).toBeLessThan(0.3);
});

for (const [lo, hi] of [[0.85, 0.95], [0.05, 0.15]]) {
  test(`stop at swing progress ~${(lo + hi) / 2}: smooth settle, then planted and in reach`, () => {
    const w = walker(); stopMidSwing(w, lo, hi);
    expect(maxJump(w, 60, () => 0)).toBeLessThan(0.3);
    expect(w.gait.allPlanted).toBe(true);
    for (let i = 0; i < 4; i++) expect(w.gait.feet[i].distanceTo(w.legs()[i].hip)).toBeLessThanOrEqual(CASTLE.thighLength + CASTLE.shinLength);
  });
  test(`stop at swing progress ~${(lo + hi) / 2} then resume before settle completes: no pop, ends planted in reach`, () => {
    const w = walker(); stopMidSwing(w, lo, hi);
    expect(maxJump(w, 30, (n) => (n < 2 ? 0 : CASTLE.walkSpeed))).toBeLessThan(0.3);
    const dt = 1 / 60;
    for (let t = 0; t < 5; t += dt) {
      w.step(CASTLE.walkSpeed);
      for (let i = 0; i < 4; i++) expect(w.gait.feet[i].distanceTo(w.legs()[i].hip)).toBeLessThanOrEqual(CASTLE.thighLength + CASTLE.shinLength);
    }
    for (let t = 0; t < CASTLE.settleTime + 0.1; t += dt) w.step(0);
    expect(w.gait.allPlanted).toBe(true);
  });
}
