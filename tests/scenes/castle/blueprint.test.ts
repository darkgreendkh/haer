import { expect, test } from 'vitest';
import { CASTLE } from '../../../src/config';
import { EYE_DIST, EYE_DY, EYE_FACING, EYE_MIRROR_X, bowFacing, createBlueprint, type PartKind } from '../../../src/scenes/grassland/castle/blueprint';

test('blueprint is deterministic', () => expect(createBlueprint(7)).toEqual(createBlueprint(7)));
test('blueprint has the expected building mix', () => {
  const bp = createBlueprint(7), n = (k: PartKind) => bp.parts.filter((p) => p.kind === k).length;
  expect(n('house')).toBeGreaterThanOrEqual(6); expect(n('house')).toBeLessThanOrEqual(10);
  expect(n('tower')).toBeGreaterThanOrEqual(2); expect(n('tower')).toBeLessThanOrEqual(3);
  expect(bp.chimneyTops.length).toBeGreaterThanOrEqual(3); expect(bp.chimneyTops.length).toBeLessThanOrEqual(5);
  expect(n('window')).toBeGreaterThanOrEqual(n('house') + n('tower'));
  expect(n('porch')).toBe(1); expect(n('door')).toBe(1);
});
test('everything sits on or above the hull and below 18 m', () => {
  for (const p of createBlueprint(7).parts) {
    if (p.kind === 'porch' || p.kind === 'railing' || p.kind === 'hull') continue;
    expect(p.position[1] - p.size[1] / 2).toBeGreaterThanOrEqual(-0.01);
    expect(p.position[1] + p.size[1] / 2).toBeLessThanOrEqual(18);
  }
});
test('door and porch face local -Z at the front', () => {
  const bp = createBlueprint(7);
  expect(bp.door[2]).toBeLessThan(bp.bounds.min[2] + 4); expect(Math.abs(bp.door[0])).toBeLessThan(0.5);
  expect(bp.porchFloorY).toBe(0);
});

test('no two windows sit side by side facing the same way (no eye pairs), across many seeds', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const w = createBlueprint(seed).parts.filter((p) => p.kind === 'window');
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) {
      const a = w[i], b = w[j];
      const facing = Math.abs(Math.atan2(Math.sin(a.rotationY - b.rotationY), Math.cos(a.rotationY - b.rotationY)));
      const sameHeight = Math.abs(a.position[1] - b.position[1]) < EYE_DY;
      const pair = facing < EYE_FACING && sameHeight
        && Math.hypot(a.position[0] - b.position[0], a.position[2] - b.position[2]) < EYE_DIST;
      // Bow-facing windows mirrored about x = 0 would frame the centred door below like a face.
      const mirrored = sameHeight && bowFacing(a.rotationY) && bowFacing(b.rotationY)
        && Math.abs(a.position[0] + b.position[0]) < EYE_MIRROR_X;
      expect(pair, `seed ${seed} windows ${i}/${j}`).toBe(false);
      expect(mirrored, `seed ${seed} mirrored bow windows ${i}/${j}`).toBe(false);
    }
  }
});
test('the building mix and height limit hold for other seeds too', () => {
  for (let seed = 1; seed <= 60; seed++) {
    const bp = createBlueprint(seed), n = (k: PartKind) => bp.parts.filter((p) => p.kind === k).length;
    expect(n('house')).toBeGreaterThanOrEqual(6); expect(n('house')).toBeLessThanOrEqual(10);
    expect(n('tower')).toBeGreaterThanOrEqual(2); expect(n('tower')).toBeLessThanOrEqual(3);
    expect(bp.chimneyTops.length).toBeGreaterThanOrEqual(3); expect(bp.chimneyTops.length).toBeLessThanOrEqual(5);
    expect(n('balcony')).toBeGreaterThanOrEqual(1);
    expect(bp.bounds.max[1]).toBeLessThanOrEqual(18);
  }
});
test('the hull carries a socket at each of the four hips', () => {
  const hull = createBlueprint(7).parts.filter((p) => p.kind === 'hull' && p.shape === 'cylinder');
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    expect(hull.some((p) => Math.abs(p.position[0] - sx * CASTLE.hipX) < 0.01 && Math.abs(p.position[2] - sz * CASTLE.hipZ) < 0.01
      && p.position[1] - p.size[1] / 2 < 0 && p.position[1] + p.size[1] / 2 > 0)).toBe(true);
  }
});
