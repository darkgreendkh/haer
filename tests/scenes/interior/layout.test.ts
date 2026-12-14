import { expect, test } from 'vitest';
import { INTERIOR } from '../../../src/config';
import { createLayout, type RoomId } from '../../../src/scenes/interior/layout';

test('stair ramps are walkable', () => {
  const layout = createLayout();
  const ramps = layout.colliders.filter((c) => c.tiltX);
  expect(ramps.length).toBeGreaterThanOrEqual(2);
  for (const c of ramps) {
    expect((Math.abs(c.tiltX!) * 180) / Math.PI).toBeLessThanOrEqual(INTERIOR.stairMaxSlopeDeg);
  }
});

test('every room path starts at the front-door spawn and ends inside its room', () => {
  const layout = createLayout();
  const rooms: RoomId[] = ['hall', 'study', 'bedroom', 'terrace'];
  for (const room of rooms) {
    const path = layout.paths[room];
    expect(path.length).toBeGreaterThanOrEqual(2);
    const start = path[0];
    expect(start[0]).toBeCloseTo(layout.frontDoor.position[0], 2);
    expect(start[1]).toBeCloseTo(0, 2);
    expect(Math.abs(start[2] - (layout.frontDoor.position[2] - 1.5))).toBeLessThan(0.2);

    const end = path[path.length - 1];
    const center = layout.rooms[room].center;
    const dist = Math.hypot(end[0] - center[0], end[1] - center[1], end[2] - center[2]);
    expect(dist).toBeLessThan(0.5);
  }
});
