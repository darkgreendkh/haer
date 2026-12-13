// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { Hud, LOADING_TEXT, loadWithOverlay } from '../../src/ui/Hud';

function loadingEl(): HTMLElement {
  // loading layer is the second layer appended by Hud
  return document.body.children[1] as HTMLElement;
}

test('loading overlay shows 正在展开草原… and hides after success', async () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  let release!: () => void;
  const p = loadWithOverlay(hud, () => new Promise<boolean>((r) => { release = () => r(true); }));
  expect(LOADING_TEXT).toBe('正在展开草原…');
  expect(loadingEl().textContent).toBe('正在展开草原…');
  expect(loadingEl().style.display).toBe('flex');
  release();
  await p;
  expect(loadingEl().style.display).toBe('none');
});

test('loading overlay hides when load fails and error propagates', async () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  await expect(loadWithOverlay(hud, () => Promise.reject(new Error('x')))).rejects.toThrow('x');
  expect(loadingEl().style.display).toBe('none');
});
