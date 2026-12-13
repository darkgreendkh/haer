// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { DomFader } from '../../src/core/Fade';

test('DomFader resolves via timeout fallback and sets opacity', async () => {
  const root = document.createElement('div');
  const f = new DomFader(root);
  await f.out(10);
  expect((root.firstElementChild as HTMLElement).style.opacity).toBe('1');
  await f.in(10);
  expect((root.firstElementChild as HTMLElement).style.opacity).toBe('0');
  f.showMessage('x');
  expect(root.textContent).toContain('x');
  f.showMessage(null);
  expect(root.textContent).not.toContain('x');
  const o = root.firstElementChild as HTMLElement;
  expect(o.style.opacity).toBe('0');
  expect(o.style.pointerEvents).toBe('none');
});
