import { describe, expect, test, vi } from 'vitest';
import { createKit } from '../../src/audio/kit';
import { NoiseBed } from '../../src/audio/layers';
import { AdaptiveSampleLoop, AudioAssetCache, SamplePool } from '../../src/audio/samples';
import { mulberry32 } from '../../src/core/random';
import { FakeAudioContext, type FakeBufferSource, type FakeGain } from '../helpers/fakeAudio';

describe('AudioAssetCache', () => {
  test('deduplicates concurrent loads and caches decoded buffers', async () => {
    const fake = new FakeAudioContext();
    let fetches = 0;
    const cache = new AudioAssetCache(fake as unknown as AudioContext, async () => {
      fetches++;
      return new ArrayBuffer(16);
    });
    const [a, b] = await Promise.all([cache.load('/audio/test.m4a'), cache.load('/audio/test.m4a')]);
    expect(fetches).toBe(1);
    expect(a).not.toBeNull();
    expect(b).toBe(a);
    expect(cache.get('/audio/test.m4a')).toBe(a);
  });

  test('returns null cleanly when fetching fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = new FakeAudioContext();
    const cache = new AudioAssetCache(fake as unknown as AudioContext, async () => { throw new Error('404'); });
    expect(await cache.load('/audio/missing.m4a')).toBeNull();
    warn.mockRestore();
  });
});

describe('SamplePool', () => {
  test('returns false until loaded, then plays variations without repeating the same clip twice in a row', async () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(7));
    let n = 0;
    fake.decode = async () => fake.createBuffer(1, 800 + ++n * 100, fake.sampleRate);
    const cache = new AudioAssetCache(fake as unknown as AudioContext, async () => new ArrayBuffer(8));
    const pool = new SamplePool(kit, ['a.m4a', 'b.m4a', 'c.m4a'], cache);
    const out = kit.gain(1);

    // Before preload finishes, returns false so caller can fall back to synthesis.
    expect(pool.play(out, 0)).toBe(false);
    expect(await pool.preload()).toBe(3);

    const playedBuffers: unknown[] = [];
    for (let i = 0; i < 12; i++) {
      expect(pool.play(out, i * 0.5, { gain: 0.5, pan: 0.2 })).toBe(true);
      const latest = fake.ofType<FakeBufferSource>('buffer-source').at(-1)!;
      playedBuffers.push(latest.buffer);
      if (i > 0) expect(playedBuffers[i]).not.toBe(playedBuffers[i - 1]);
    }
  });
});

describe('AdaptiveSampleLoop', () => {
  test('crossfades from fallback synthesis into the loaded recording and supports set()', async () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(8));
    const cache = new AudioAssetCache(fake as unknown as AudioContext, async () => new ArrayBuffer(8));
    const fallback = new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: 1200, gain: 0.1 });
    const loop = new AdaptiveSampleLoop(kit, '/audio/rain.m4a', { gain: 0.4, lowpassHz: 2400, fadeSeconds: 1, fallback }, cache);

    expect(await loop.ready).toBe(true);
    loop.set(0.25, 800, 0.2);
    fake.advance(2.0);
    expect(loop.output.gain.value).toBeCloseTo(0.25, 2);
    expect(loop.filter.frequency.value).toBeCloseTo(800, 0);

    loop.dispose();
    expect((loop.output as unknown as FakeGain).disconnected).toBe(true);
  });
});
