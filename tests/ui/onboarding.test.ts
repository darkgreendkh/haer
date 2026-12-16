import { expect, test } from 'vitest';
import {
  MOVE_HINT_DELAY,
  MOVE_HINT_TEXT,
  OnboardingHints,
  SIT_HINT_DURATION,
  SIT_HINT_TEXT,
} from '../../src/ui/Onboarding';

test('shows WASD hint only after idle delay and never again once the player moves', () => {
  const hints = new OnboardingHints();
  expect(hints.update({ dt: 4, playing: true, moving: false, sitting: false, introActive: false })).toBeNull();
  expect(hints.update({ dt: MOVE_HINT_DELAY, playing: true, moving: false, sitting: false, introActive: false })).toBe(MOVE_HINT_TEXT);

  // Moving clears and permanently learns it.
  expect(hints.update({ dt: 0.1, playing: true, moving: true, sitting: false, introActive: false })).toBeNull();
  expect(hints.update({ dt: 20, playing: true, moving: false, sitting: false, introActive: false })).toBeNull();
});

test('briefly shows stand-up hint when sitting, then fades away', () => {
  const hints = new OnboardingHints();
  expect(hints.update({ dt: 0.1, playing: true, moving: false, sitting: true, introActive: false })).toBe(SIT_HINT_TEXT);
  expect(hints.update({ dt: SIT_HINT_DURATION + 0.5, playing: true, moving: false, sitting: true, introActive: false })).toBeNull();
});
