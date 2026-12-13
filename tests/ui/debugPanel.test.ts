// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { DebugPanel, formatDebug } from '../../src/ui/DebugPanel';

test('formatDebug rounds fps and shows calls and triangles', () => {
  expect(formatDebug(59.6, 123, 45678)).toBe('FPS 60\nDraw calls 123\nTriangles 45678');
});

test('DebugPanel mounts top-left and updates about twice a second', () => {
  const panel = new DebugPanel(document.body);
  const el = document.body.lastElementChild as HTMLElement;
  expect(el.style.top).toBe('0px');
  expect(el.style.left).toBe('0px');
  // 10 frames of 0.1s: first report after 0.5s window
  for (let i = 0; i < 4; i++) panel.frame(0.1, 5, 100);
  expect(el.textContent).toBe('');
  panel.frame(0.1, 5, 100);
  expect(el.textContent).toBe('FPS 10\nDraw calls 5\nTriangles 100');
});
