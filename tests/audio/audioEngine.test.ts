import { afterEach, describe, expect, test, vi } from 'vitest';
import { AUDIO } from '../../src/config';
import { AudioEngine } from '../../src/audio/AudioEngine';
import { FakeAudioContext, type FakeGain } from '../helpers/fakeAudio';

function fakeDoc() {
  let listener: (() => void) | null = null;
  const doc = {
    visibilityState: 'visible' as DocumentVisibilityState,
    addEventListener: (_: string, cb: () => void) => { listener = cb; },
    removeEventListener: () => { listener = null; },
    set(state: DocumentVisibilityState) { doc.visibilityState = state; listener?.(); },
  };
  return doc;
}

function setup() {
  const fake = new FakeAudioContext();
  const doc = fakeDoc();
  let made = 0;
  const engine = new AudioEngine({
    createContext: () => { made++; return fake as unknown as AudioContext; },
    doc: doc as unknown as Document,
  });
  const master = () => fake.ofType<FakeGain>('gain')[0];
  return { fake, doc, engine, master, made: () => made };
}

afterEach(() => { vi.useRealTimers(); });

describe('AudioEngine', () => {
  test('nothing exists before unlock', () => {
    const { engine, made } = setup();
    expect(engine.unlocked).toBe(false);
    expect(engine.bus('ambience')).toBeNull();
    expect(made()).toBe(0);
  });

  test('unlock creates the context once, resumes it and lets the master rise from silence', () => {
    const { engine, fake, master, made } = setup();
    engine.unlock();
    engine.unlock();
    expect(made()).toBe(1);
    expect(fake.state).toBe('running');
    expect(master().gain.at(0)).toBe(0);
    expect(master().gain.at(AUDIO.unlockFadeIn / 2)).toBeCloseTo(AUDIO.master / 2, 5);
    expect(master().gain.at(AUDIO.unlockFadeIn)).toBeCloseTo(AUDIO.master, 5);
  });

  test('four buses at their default levels feed the master', () => {
    const { engine, master } = setup();
    engine.unlock();
    for (const name of ['ambience', 'sfx', 'music', 'ui'] as const) {
      const bus = engine.bus(name) as unknown as FakeGain;
      expect(bus.gain.value).toBe(AUDIO.buses[name]);
      expect(bus.outputs.has(master())).toBe(true);
    }
  });

  test('onUnlock callbacks run on unlock, or at once afterwards', () => {
    const { engine } = setup();
    const calls: string[] = [];
    engine.onUnlock(() => calls.push('early'));
    expect(calls).toEqual([]);
    engine.unlock();
    engine.onUnlock(() => calls.push('late'));
    expect(calls).toEqual(['early', 'late']);
  });

  test('pausing ducks the master by a ramp and unpausing brings it back', () => {
    const { engine, fake, master } = setup();
    engine.unlock();
    fake.advance(AUDIO.unlockFadeIn + 1);
    engine.setPaused(true);
    const t0 = fake.currentTime;
    expect(master().gain.at(t0 + AUDIO.pauseFade)).toBeCloseTo(AUDIO.master * AUDIO.pauseDuck, 5);
    expect(master().gain.at(t0 + AUDIO.pauseFade / 2)).toBeGreaterThan(AUDIO.master * AUDIO.pauseDuck);
    fake.advance(AUDIO.pauseFade + 1);
    engine.setPaused(false);
    expect(master().gain.at(fake.currentTime + AUDIO.pauseFade)).toBeCloseTo(AUDIO.master, 5);
  });

  test('hiding the tab fades out, then suspends; showing it resumes and fades back in', () => {
    vi.useFakeTimers();
    const { engine, fake, doc, master } = setup();
    engine.unlock();
    fake.advance(AUDIO.unlockFadeIn + 1);
    doc.set('hidden');
    const t0 = fake.currentTime;
    expect(master().gain.at(t0 + AUDIO.hideFade)).toBeCloseTo(0, 5);
    expect(fake.state).toBe('running');
    vi.advanceTimersByTime((AUDIO.hideFade + 0.3) * 1000);
    expect(fake.state).toBe('suspended');
    fake.advance(10);
    doc.set('visible');
    expect(fake.state).toBe('running');
    expect(master().gain.at(fake.currentTime + AUDIO.hideFade)).toBeCloseTo(AUDIO.master, 5);
  });

  test('showing the tab again before the fade finishes cancels the suspend', () => {
    vi.useFakeTimers();
    const { engine, fake, doc } = setup();
    engine.unlock();
    doc.set('hidden');
    vi.advanceTimersByTime(500);
    doc.set('visible');
    vi.advanceTimersByTime(10_000);
    expect(fake.state).toBe('running');
  });

  test('a context that cannot be created leaves the engine silent but usable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = new AudioEngine({ createContext: () => { throw new Error('no audio'); }, doc: null });
    engine.unlock();
    expect(engine.unlocked).toBe(false);
    engine.setPaused(true);
    engine.setHidden(true);
    expect(engine.level()).toBe(-Infinity);
    warn.mockRestore();
  });

  test('dispose closes the context', () => {
    const { engine, fake } = setup();
    engine.unlock();
    engine.dispose();
    expect(fake.state).toBe('closed');
    expect(engine.bus('sfx')).toBeNull();
  });
});
