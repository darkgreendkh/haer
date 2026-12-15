import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { AmbienceDirector, type Ambience, type AmbienceSource } from '../../src/audio/AmbienceDirector';
import { AudioEngine } from '../../src/audio/AudioEngine';
import type { FrameContext } from '../../src/core/GameScene';
import { FakeAudioContext, type FakeGain } from '../helpers/fakeAudio';

const frame: FrameContext = { dt: 1 / 60, elapsed: 0, player: new THREE.Vector3(), camera: new THREE.PerspectiveCamera() };

function source(id: string, log: string[]): AmbienceSource & { built: number } {
  const src = {
    id,
    built: 0,
    createAmbience(kit: Parameters<NonNullable<AmbienceSource['createAmbience']>>[0]): Ambience {
      src.built++;
      log.push(`build:${id}`);
      const output = kit.gain(1);
      return {
        output,
        update: () => { log.push(`update:${id}`); },
        dispose: () => { log.push(`dispose:${id}`); },
      };
    },
  };
  return src;
}

function setup() {
  const fake = new FakeAudioContext();
  const engine = new AudioEngine({ createContext: () => fake as unknown as AudioContext, doc: null });
  const director = new AmbienceDirector(engine);
  const log: string[] = [];
  /** The per-voice gain feeding the ambience bus most recently created. */
  const voiceGains = () => {
    const bus = engine.bus('ambience') as unknown as FakeGain;
    return fake.ofType<FakeGain>('gain').filter((g) => g.outputs.has(bus));
  };
  return { fake, engine, director, log, voiceGains };
}

describe('AmbienceDirector', () => {
  test('before unlock it only remembers the scene; it starts on the first update after unlock', () => {
    const { engine, director, log } = setup();
    const a = source('a', log);
    director.enter(a, 1);
    director.update(frame);
    expect(log).toEqual([]);
    expect(director.currentId).toBe('a');
    engine.unlock();
    director.update(frame);
    expect(log).toEqual(['build:a', 'update:a']);
  });

  test('a new voice fades in from silence over the given time', () => {
    const { fake, engine, director, log, voiceGains } = setup();
    engine.unlock();
    director.enter(source('a', log), 2);
    const g = voiceGains()[0];
    expect(g.gain.at(0)).toBe(0);
    expect(g.gain.at(1)).toBeCloseTo(0.5, 5);
    expect(g.gain.at(2)).toBeCloseTo(1, 5);
    expect(fake.currentTime).toBe(0);
  });

  test('crossfade: the old world fades out while the new comes in, then the old is disposed', () => {
    const { fake, engine, director, log, voiceGains } = setup();
    engine.unlock();
    director.enter(source('a', log), 0.5);
    fake.advance(1);
    director.crossfade(source('b', log), 1.5);
    const [ga, gb] = voiceGains();
    expect(ga.gain.at(fake.currentTime + 0.75)).toBeCloseTo(0.5, 5);
    expect(gb.gain.at(fake.currentTime + 0.75)).toBeCloseTo(0.5, 5);
    director.update(frame);
    expect(log).not.toContain('dispose:a');
    expect(log).not.toContain('update:a');
    expect(director.fadingCount).toBe(1);
    fake.advance(1.6);
    director.update(frame);
    expect(log).toContain('dispose:a');
    expect(director.fadingCount).toBe(0);
    expect(ga.disconnected).toBe(true);
    expect(director.currentId).toBe('b');
  });

  test('leave fades out with the paper fade; the next enter starts the new scene', () => {
    const { fake, engine, director, log } = setup();
    engine.unlock();
    director.enter(source('a', log), 0.5);
    director.leave(0.4);
    expect(director.currentId).toBeNull();
    fake.advance(0.5);
    director.update(frame);
    expect(log).toContain('dispose:a');
    director.enter(source('b', log), 1.2);
    director.update(frame);
    expect(log.at(-1)).toBe('update:b');
  });

  test('entering the scene that is already playing keeps its voice', () => {
    const { engine, director, log } = setup();
    engine.unlock();
    const a = source('a', log);
    director.enter(a, 0.5);
    director.enter(a, 0.5);
    expect(a.built).toBe(1);
  });

  test('a scene without ambience is silent, and one whose ambience throws is silent too', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { engine, director, voiceGains } = setup();
    engine.unlock();
    director.enter({ id: 'quiet' }, 1);
    director.update(frame);
    director.enter({ id: 'broken', createAmbience: () => { throw new Error('x'); } }, 1);
    director.update(frame);
    expect(voiceGains()).toHaveLength(0);
    expect(director.currentId).toBe('broken');
    warn.mockRestore();
  });

  test('dispose releases the current and fading voices', () => {
    const { fake, engine, director, log } = setup();
    engine.unlock();
    director.enter(source('a', log), 0.5);
    fake.advance(1);
    director.crossfade(source('b', log), 1.5);
    director.dispose();
    expect(log).toContain('dispose:a');
    expect(log).toContain('dispose:b');
  });
});
