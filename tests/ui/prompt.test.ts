// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { Hud } from '../../src/ui/Hud';

test('setPrompt shows the key and text, null hides it', () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const promptEl = document.body.querySelector('[data-hud="prompt"]') as HTMLElement;
  expect(promptEl).not.toBeNull();
  expect(promptEl.style.visibility).toBe('hidden');
  expect(promptEl.style.opacity).toBe('0');

  hud.setPrompt('添柴');
  expect(promptEl.style.visibility).toBe('visible');
  expect(promptEl.style.opacity).toBe('1');
  expect(promptEl.textContent).toBe('E 添柴');

  hud.setPrompt(null);
  expect(promptEl.style.opacity).toBe('0');
  expect(promptEl.style.visibility).toBe('hidden');
  // The words stay while the pill fades, so they dissolve with it instead of blinking out first.
  expect(promptEl.textContent).toBe('E 添柴');
  // visibility flips only after the fade has run.
  expect(promptEl.style.transition).toContain('visibility 0s linear 260ms');
});

test('hints fade in and out instead of popping, and stay hidden while paused', () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const hintEl = document.body.querySelector('[data-hud="hint"]') as HTMLElement;
  hud.setHint('WASD 走走看');
  expect(hintEl.style.opacity).toBe('1');
  expect(hintEl.style.display).not.toBe('none');
  hud.setPaused(true);
  expect(hintEl.style.opacity).toBe('0');
  hud.setHint('WASD 走走看');
  expect(hintEl.style.opacity).toBe('0');
});
