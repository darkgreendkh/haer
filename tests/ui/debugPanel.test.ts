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
  expect(el.textContent).toBe('FPS 10\nDraw calls 5\nTriangles 100\nWorst frame 10 FPS\nMin FPS -');
});

test('formatDebug appends worst and minimum FPS', () => {
  expect(formatDebug(60, 1, 2, 24.4, 20.2)).toBe('FPS 60\nDraw calls 1\nTriangles 2\nWorst frame 24 FPS\nMin FPS 20');
});

test('worst frame of the window is reported as FPS', () => {
  document.body.innerHTML = '';
  const panel = new DebugPanel(document.body);
  const el = document.body.lastElementChild as HTMLElement;
  for (let i = 0; i < 49; i++) panel.frame(0.01, 1, 1);
  panel.frame(0.04, 1, 1); // closes the 0.5 s window
  expect(el.textContent).toContain('Worst frame 25 FPS');
});

test('running minimum ignores the first 2 s and keeps the lowest later frame', () => {
  document.body.innerHTML = '';
  const panel = new DebugPanel(document.body);
  const el = document.body.lastElementChild as HTMLElement;
  panel.frame(0.1, 1, 1); // warm-up hitch
  for (let i = 0; i < 37; i++) panel.frame(0.05, 1, 1); // up to 1.95 s
  for (let i = 0; i < 20; i++) panel.frame(0.01, 1, 1);
  panel.frame(0.04, 1, 1); // 25 FPS after warm-up
  for (let i = 0; i < 100; i++) panel.frame(0.01, 1, 1);
  expect(el.textContent).toContain('Min FPS 25');
});
