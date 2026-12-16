import { describe, expect, test } from 'vitest';
import { createKit, fillNoise, makeLoopable } from '../../src/audio/kit';
import { mulberry32 } from '../../src/core/random';
import { FakeAudioContext, type FakeBufferSource } from '../helpers/fakeAudio';

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);

describe('noise', () => {
  test.each(['white', 'pink', 'brown'] as const)('%s noise is zero-mean and normalised', (color) => {
    const a = new Float32Array(20000);
    fillNoise(color, a, mulberry32(1));
    const mean = a.reduce((s, x) => s + x, 0) / a.length;
    expect(Math.abs(mean)).toBeLessThan(1e-4);
    expect(rms(a)).toBeCloseTo(0.2, 3);
  });

  test('brown noise is smoother than pink, pink smoother than white', () => {
    const diff = (color: 'white' | 'pink' | 'brown') => {
      const a = new Float32Array(20000);
      fillNoise(color, a, mulberry32(2));
      let d = 0;
      for (let i = 1; i < a.length; i++) d += Math.abs(a[i] - a[i - 1]);
      return d / a.length;
    };
    expect(diff('brown')).toBeLessThan(diff('pink'));
    expect(diff('pink')).toBeLessThan(diff('white'));
  });

  test('a loopable buffer joins its end to its start without a jump', () => {
    const src = new Float32Array(12000);
    fillNoise('brown', src, mulberry32(3));
    const out = makeLoopable(src, 10000, 1000);
    expect(out.length).toBe(10000);
    // The step across the loop point is as small as a step inside the buffer.
    const seam = Math.abs(out[0] - out[out.length - 1]);
    let typical = 0;
    for (let i = 1; i < out.length; i++) typical = Math.max(typical, Math.abs(out[i] - out[i - 1]));
    expect(seam).toBeLessThanOrEqual(typical);
  });
});

describe('createKit', () => {
  test('noise buffers are stereo, made once per context and colour', () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(4));
    const a = kit.noise('pink');
    expect(a.numberOfChannels).toBe(2);
    expect(kit.noise('pink')).toBe(a);
    expect(createKit(fake as unknown as AudioContext).noise('pink')).toBe(a);
    expect(kit.noise('white')).not.toBe(a);
  });

  test('loop starts a looping source from a random point', () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, () => 0.5);
    const out = kit.gain(1);
    kit.loop(kit.noise('white'), out);
    const src = fake.ofType<FakeBufferSource>('buffer-source')[0];
    expect(src.loop).toBe(true);
    expect(src.offset).toBeCloseTo(kit.noise('white').duration / 2, 5);
    expect(src.outputs.has(out as never)).toBe(true);
  });
});
