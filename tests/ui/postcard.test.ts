import { expect, test } from 'vitest';
import { PHOTO_FRAME_MAX_H, PHOTO_FRAME_MAX_W, aspectRatioValue, photoFrameRect } from '../../src/ui/postcard';

test('photoFrameRect is centred, keeps the aspect and stays inside the frame limits', () => {
  for (const [w, h] of [[1280, 720], [800, 600], [600, 900]]) {
    for (const aspect of ['landscape', 'portrait', 'square'] as const) {
      const r = photoFrameRect(w, h, aspect);
      expect(r.w / r.h).toBeCloseTo(aspectRatioValue(aspect), 5);
      expect(r.w).toBeLessThanOrEqual(w * PHOTO_FRAME_MAX_W + 1e-6);
      expect(r.h).toBeLessThanOrEqual(h * PHOTO_FRAME_MAX_H + 1e-6);
      expect(r.x + r.w / 2).toBeCloseTo(w / 2, 5);
      expect(r.y + r.h / 2).toBeCloseTo(h / 2, 5);
    }
  }
});

test('the same frame scales with the canvas, so the card keeps exactly what the on-screen frame showed', () => {
  const css = photoFrameRect(1000, 600, 'landscape');
  const px = photoFrameRect(2000, 1200, 'landscape');
  expect(px.x).toBeCloseTo(css.x * 2, 5);
  expect(px.w).toBeCloseTo(css.w * 2, 5);
});
