import * as THREE from 'three';
import { expect, test } from 'vitest';
import { SNOWPEAK } from '../../../src/config';
import { createFootprints } from '../../../src/scenes/snowpeak/footprints';
import { createSnowpeakLayout } from '../../../src/scenes/snowpeak/layout';

const layout = createSnowpeakLayout(SNOWPEAK.seed);
const DT = 1 / 60;

test('footprints appear only while walking on snow, alternate sides, sit on the ground and are capped', () => {
  const fp = createFootprints(layout);
  const feet = new THREE.Vector3();
  const out = new THREE.Vector3();

  // 1. Walk 10 m straight south along x = 0 on open snow (z = 38 -> 28).
  const zStart = 38;
  const walkDist = 10;
  const walkSpeed = 4;
  const steps = Math.round((walkDist / walkSpeed) / DT);
  for (let i = 0; i <= steps; i++) {
    const z = zStart - (walkDist * i) / steps;
    expect(layout.isSnow(0, z)).toBe(true);
    feet.set(0, layout.heightAt(0, z), z);
    fp.update(DT, feet);
  }

  const after10m = fp.count();
  expect(after10m).toBeGreaterThanOrEqual(13);
  expect(after10m).toBeLessThanOrEqual(15);

  // Heading south (-Z), perpendicular lateral axis is X: prints alternate +0.12 and -0.12 along X, each sitting at heightAt + 0.01.
  let prevSign = 0;
  for (let i = 0; i < after10m; i++) {
    fp.printAt(i, out);
    expect(Math.abs(Math.abs(out.x) - 0.12), `print ${i} lateral offset`).toBeLessThan(0.02);
    const sign = Math.sign(out.x);
    expect(sign).not.toBe(0);
    if (i > 0) expect(sign, `print ${i} alternates side`).toBe(-prevSign);
    prevSign = sign;
    const expectedY = layout.heightAt(out.x, out.z) + 0.01;
    expect(Math.abs(out.y - expectedY), `print ${i} ground sit`).toBeLessThan(0.02);
  }

  // 2. Stand still in place for 3 s -> count does not grow.
  for (let i = 0; i < Math.round(3 / DT); i++) {
    fp.update(DT, feet);
  }
  expect(fp.count()).toBe(after10m);

  // 3. Airborne (feet 0.5 m above ground) moving 3 m -> count does not grow.
  const airSteps = Math.round((3 / walkSpeed) / DT);
  for (let i = 1; i <= airSteps; i++) {
    const z = 28 - (3 * i) / airSteps;
    feet.set(0, layout.heightAt(0, z) + 0.5, z);
    fp.update(DT, feet);
  }
  expect(fp.count()).toBe(after10m);

  // 4. Walk across the wooden hut deck -> count does not grow.
  const { deck } = layout.hut;
  const deckZ = (deck.min.z + deck.max.z) / 2;
  const deckSpan = (deck.max.x - deck.min.x) - 0.8;
  const deckSteps = Math.round((deckSpan / walkSpeed) / DT);
  for (let i = 0; i <= deckSteps; i++) {
    const x = -deckSpan / 2 + (deckSpan * i) / deckSteps;
    expect(layout.isSnow(x, deckZ)).toBe(false);
    feet.set(x, layout.heightAt(x, deckZ), deckZ);
    fp.update(DT, feet);
  }
  expect(fp.count()).toBe(after10m);

  // 5. Walk 1000 m in loops on snow -> count is capped at SNOWPEAK.footprints.
  // Use dt small enough that prints stay younger than footprintLife while covering 1000 m, or normal speed:
  // at runSpeed 7 m/s, 80 * 0.7 = 56 m takes 8 s << footprintLife (40 s), so the cap is hit hard!
  const loopR = 8;
  const totalDist = 1000;
  const stepLen = 0.25;
  const loopSteps = Math.ceil(totalDist / stepLen);
  for (let i = 0; i <= loopSteps; i++) {
    const a = (i * stepLen) / loopR;
    const x = Math.cos(a) * loopR;
    const z = 20 + Math.sin(a) * loopR;
    feet.set(x, layout.heightAt(x, z), z);
    fp.update(0.01, feet);
    expect(fp.count()).toBeLessThanOrEqual(SNOWPEAK.footprints);
  }
  expect(fp.count()).toBe(SNOWPEAK.footprints);

  // 6. Advance past footprintLife while standing still -> old prints fade away completely.
  for (let i = 0; i < 100; i++) fp.update(SNOWPEAK.footprintLife / 80, feet);
  expect(fp.count()).toBe(0);

  fp.dispose();
});
