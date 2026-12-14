// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { Hud } from '../../src/ui/Hud';

test('setPrompt shows the key and text, null hides it', () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const promptEl = document.body.querySelector('[data-hud="prompt"]') as HTMLElement;
  expect(promptEl).not.toBeNull();
  expect(promptEl.style.display).toBe('none');

  hud.setPrompt('添柴');
  expect(promptEl.style.display).not.toBe('none');
  expect(promptEl.textContent).toBe('E 添柴');

  hud.setPrompt(null);
  expect(promptEl.style.display).toBe('none');
  expect(promptEl.textContent).toBe('');
});
