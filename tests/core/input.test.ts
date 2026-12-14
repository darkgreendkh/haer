// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Input } from '../../src/core/Input';

let target: HTMLElement;
let input: Input;

function setLockElement(el: Element | null): void {
  Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => el });
  document.dispatchEvent(new Event('pointerlockchange'));
}
function key(type: 'keydown' | 'keyup', code: string): void {
  window.dispatchEvent(new KeyboardEvent(type, { code }));
}
function move(movementX: number, movementY = 0): void {
  window.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY } as MouseEventInit));
}

beforeEach(() => {
  target = document.createElement('div');
  document.body.appendChild(target);
  input = new Input(target);
});
afterEach(() => {
  input.dispose();
  setLockElement(null);
  Reflect.deleteProperty(document, 'pointerLockElement');
  Reflect.deleteProperty(document, 'visibilityState');
  target.remove();
});

test('clears held keys on window blur', () => {
  key('keydown', 'KeyW');
  expect(input.moveInput().forward).toBe(1);
  window.dispatchEvent(new Event('blur'));
  expect(input.moveInput().forward).toBe(0);
});

test('clears held keys when document becomes hidden', () => {
  key('keydown', 'KeyD');
  expect(input.moveInput().right).toBe(1);
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  expect(input.moveInput().right).toBe(0);
});

test('maps keys to move input', () => {
  key('keydown', 'KeyS');
  key('keydown', 'KeyA');
  key('keydown', 'ShiftRight');
  key('keydown', 'Space');
  expect(input.moveInput()).toEqual({ forward: -1, right: -1, run: true, jump: true });
  key('keyup', 'Space');
  expect(input.moveInput().jump).toBe(false);
});

test('ignores mouse delta when unlocked', () => {
  move(50);
  expect(input.consumeMouseDelta()).toEqual({ dx: 0, dy: 0 });
});

test('accumulates and clears mouse delta when locked', () => {
  setLockElement(target);
  expect(input.locked).toBe(true);
  move(999, 999); // first event after lock is dropped
  move(10, 2);
  move(20, 3);
  expect(input.consumeMouseDelta()).toEqual({ dx: 30, dy: 5 });
  expect(input.consumeMouseDelta()).toEqual({ dx: 0, dy: 0 });
});

test('onLockChange fires with lock state', () => {
  const seen: boolean[] = [];
  input.onLockChange((l) => seen.push(l));
  setLockElement(target);
  setLockElement(null);
  expect(seen).toEqual([true, false]);
});

test('first mousemove after lock is ignored, second counts', () => {
  setLockElement(target);
  move(40, 40);
  expect(input.consumeMouseDelta()).toEqual({ dx: 0, dy: 0 });
  move(7, 3);
  expect(input.consumeMouseDelta()).toEqual({ dx: 7, dy: 3 });
});

test('single event larger than 200 is ignored', () => {
  setLockElement(target);
  move(1, 1);
  move(500, 0);
  move(0, -500);
  move(5, 5);
  expect(input.consumeMouseDelta()).toEqual({ dx: 5, dy: 5 });
});

test('losing lock clears held keys and pending mouse delta', () => {
  setLockElement(target);
  move(1, 1);
  key('keydown', 'KeyW');
  move(10, 10);
  expect(input.moveInput().forward).toBe(1);
  setLockElement(null);
  expect(input.moveInput().forward).toBe(0);
  expect(input.consumeMouseDelta()).toEqual({ dx: 0, dy: 0 });
});

test('requestLock swallows a rejected requestPointerLock promise', async () => {
  const proc = (globalThis as unknown as { process: { on(e: string, f: (x: unknown) => void): void; off(e: string, f: (x: unknown) => void): void } }).process;
  const unhandled: unknown[] = [];
  const onUnhandled = (e: unknown) => unhandled.push(e);
  proc.on('unhandledRejection', onUnhandled);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  (target as unknown as { requestPointerLock: () => Promise<void> }).requestPointerLock =
    () => Promise.reject(new Error('WrongDocumentError'));
  expect(() => input.requestLock()).not.toThrow();
  await new Promise((r) => setTimeout(r, 20));
  proc.off('unhandledRejection', onUnhandled);
  expect(unhandled).toEqual([]);
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test('consumeInteract fires once per E press and ignores key repeat', () => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', repeat: false }));
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', repeat: true }));
  expect(input.consumeInteract()).toBe(true);
  expect(input.consumeInteract()).toBe(false);
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', repeat: true }));
  expect(input.consumeInteract()).toBe(false);
});

test('a left click counts only while the pointer is locked', () => {
  window.dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
  expect(input.consumeInteract()).toBe(false);
  setLockElement(target);
  window.dispatchEvent(new MouseEvent('mousedown', { button: 2 }));
  expect(input.consumeInteract()).toBe(false);
  window.dispatchEvent(new MouseEvent('mousedown', { button: 0 }));
  expect(input.consumeInteract()).toBe(true);
  expect(input.consumeInteract()).toBe(false);
});
