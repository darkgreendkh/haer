// @vitest-environment jsdom
import { expect, test, vi } from 'vitest';
import { LOAD_FAILED_TEXT } from '../../src/core/SceneManager';
import { Hud, LOADING_TEXT, bootWithOverlay } from '../../src/ui/Hud';

function loadingEl(): HTMLElement {
  // loading layer is the second layer appended by Hud
  return document.body.children[1] as HTMLElement;
}

test('overlay shows 正在展开草原… during boot and hides after success', async () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  let release!: () => void;
  const p = bootWithOverlay(hud, () => new Promise<void>((r) => { release = r; }));
  expect(LOADING_TEXT).toBe('正在展开草原…');
  expect(loadingEl().textContent).toBe('正在展开草原…');
  expect(loadingEl().style.display).toBe('flex');
  release();
  await p;
  expect(loadingEl().style.display).toBe('none');
});

test('failed boot keeps overlay visible with failure text, logs cause, does not reject', async () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const cause = new Error('wasm');
  await expect(bootWithOverlay(hud, () => Promise.reject(cause))).resolves.toBeUndefined();
  expect(loadingEl().style.display).toBe('flex');
  expect(loadingEl().textContent).toBe(LOAD_FAILED_TEXT);
  expect(err).toHaveBeenCalledWith(cause);
  err.mockRestore();
});

test('synchronous throw in boot is also handled', async () => {
  document.body.innerHTML = '';
  const hud = new Hud(document.body);
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  await bootWithOverlay(hud, async () => { throw new Error('webgl'); });
  expect(loadingEl().textContent).toBe(LOAD_FAILED_TEXT);
  err.mockRestore();
});
