import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { AudioEngine } from '../../src/audio/AudioEngine';
import { createKit } from '../../src/audio/kit';
import { Sfx } from '../../src/audio/SfxPlayer';
import { PROMPT_SOUNDS, SFX, type SfxName, type Surface, footstep } from '../../src/audio/sfxLibrary';
import { mulberry32 } from '../../src/core/random';
import { FakeAudioContext, type FakeBufferSource, type FakeGain, type FakeOscillator } from '../helpers/fakeAudio';

function sources(fake: FakeAudioContext) {
  return [...fake.ofType<FakeOscillator>('oscillator'), ...fake.ofType<FakeBufferSource>('buffer-source')];
}

/** Largest gain any envelope ramps to. */
function peakGain(fake: FakeAudioContext, except: FakeGain): number {
  let p = 0;
  for (const g of fake.ofType<FakeGain>('gain')) {
    if (g === except) continue;
    for (const e of g.gain.events) if ('value' in e) p = Math.max(p, e.value);
  }
  return p;
}

describe.each(Object.keys(SFX) as SfxName[])('sound %s', (name) => {
  test('plays, ends within a few seconds, and stays gentle', () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(3));
    const out = kit.gain(1);
    SFX[name](kit, out, 2);
    const s = sources(fake);
    expect(s.length).toBeGreaterThan(0);
    for (const src of s) {
      expect(src.startedAt).toBeGreaterThanOrEqual(2);
      expect(src.stoppedAt! - 2).toBeLessThan(7);
    }
    expect(peakGain(fake, out as unknown as FakeGain)).toBeLessThanOrEqual(0.12);
  });
});

describe.each(['grass', 'wood', 'stone', 'gravel', 'snow', 'earth', 'puddle'] as Surface[])('footstep on %s', (surface) => {
  test('is short and quiet, a landing a little louder', () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(4));
    const out = kit.gain(1);
    footstep(kit, out, 1, surface);
    for (const src of sources(fake)) expect(src.stoppedAt! - 1).toBeLessThan(0.8);
    const step = peakGain(fake, out as unknown as FakeGain);
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThanOrEqual(0.1);
  });
});

describe('prompt sounds', () => {
  /** Every Chinese string literal on a `prompt:` line, plus the snowman's prompt list, across src/. */
  function promptsInSource(): string[] {
    const sources = import.meta.glob('../../src/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const found = new Set<string>();
    const cjk = /'([^']*[一-鿿][^']*)'/g;
    for (const text of Object.values(sources)) {
      for (const line of text.split('\n')) {
        if (!/prompt|PROMPTS|preparingPrompt|return '/.test(line)) continue;
        if (/^\s*(\/\/|\*)/.test(line)) continue;
        for (const m of line.matchAll(cjk)) found.add(m[1]);
      }
    }
    return [...found];
  }

  test('every prompt in the game has an entry (a sound, or null for silent)', () => {
    const prompts = promptsInSource();
    expect(prompts.length).toBeGreaterThan(70);
    const missing = prompts.filter((p) => !(p in PROMPT_SOUNDS));
    expect(missing).toEqual([]);
  });

  test('every entry names a real sound', () => {
    for (const v of Object.values(PROMPT_SOUNDS)) if (v !== null) expect(SFX).toHaveProperty(v);
  });
});

describe('Sfx', () => {
  function rig() {
    const fake = new FakeAudioContext();
    const engine = new AudioEngine({ createContext: () => fake as unknown as AudioContext, doc: null });
    return { fake, engine, sfx: new Sfx(engine) };
  }
  const item = (sound?: SfxName | null) => ({ object: new THREE.Object3D(), prompt: () => 'x', interact: () => {}, ...(sound !== undefined ? { sound } : {}) });

  test('silent until audio is unlocked', () => {
    const { fake, sfx } = rig();
    sfx.play('bell');
    sfx.step('wood');
    expect(sources(fake)).toHaveLength(0);
  });

  test('plays into the sfx bus, by the prompt table or the item override', () => {
    const { fake, engine, sfx } = rig();
    engine.unlock();
    sfx.interaction(item(), '敲一下铜铃');
    const afterBell = sources(fake).length;
    expect(afterBell).toBeGreaterThan(0);
    sfx.interaction(item(), '火很旺了'); // silent entry
    expect(sources(fake).length).toBe(afterBell);
    sfx.interaction(item(null), '敲一下铜铃'); // the item asks for silence
    expect(sources(fake).length).toBe(afterBell);
    sfx.interaction(item('switch'), '火很旺了');
    expect(sources(fake).length).toBeGreaterThan(afterBell);
  });
});
