// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { Hud } from '../../src/ui/Hud';

function setup() {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const dot = document.body.lastElementChild as HTMLElement;
  return { hud, dot };
}

test('crosshair is a small centred dot, visible while playing', () => {
  const { dot } = setup();
  expect(dot.style.left).toBe('50%');
  expect(dot.style.top).toBe('50%');
  expect(dot.style.display).toBe('block');
  expect(parseInt(dot.style.width)).toBeLessThanOrEqual(8);
});

test('crosshair is hidden while paused', () => {
  const { hud, dot } = setup();
  hud.setPaused(true);
  expect(dot.style.display).toBe('none');
  hud.setPaused(false);
  expect(dot.style.display).toBe('block');
});

test('crosshair stays hidden in still mode, even when unpaused', () => {
  const { hud, dot } = setup();
  hud.setCrosshairEnabled(false);
  hud.setPaused(false);
  expect(dot.style.display).toBe('none');
});
