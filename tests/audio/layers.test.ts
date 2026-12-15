import { describe, expect, test, vi } from 'vitest';
import { AUDIO } from '../../src/config';
import { createKit } from '../../src/audio/kit';
import { Mix, NoiseBed, SampleLoop, Scatter } from '../../src/audio/layers';
import { FakeAudioContext, type FakeBufferSource, type FakeGain } from '../helpers/fakeAudio';

function kitWith(rng: () => number = () => 0.5) {
  const fake = new FakeAudioContext();
  return { fake, kit: createKit(fake as unknown as AudioContext, rng) };
}

describe('NoiseBed', () => {
  test('noise -> filter -> gain, and set() eases gain and frequency', () => {
    const { fake, kit } = kitWith();
    const bed = new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 500, q: 0.8, gain: 0.2 });
    expect(bed.filter.type).toBe('bandpass');
    expect(bed.output.gain.value).toBe(0.2);
    bed.set(0.6, 900, 0.1);
    fake.advance(1);
    expect(bed.output.gain.value).toBeCloseTo(0.6, 3);
    expect(bed.filter.frequency.value).toBeCloseTo(900, 0);
    bed.dispose();
    const src = fake.ofType<FakeBufferSource>('buffer-source')[0];
    expect(src.stoppedAt).not.toBeNull();
    expect((bed.output as unknown as FakeGain).disconnected).toBe(true);
  });
});

describe('Scatter', () => {
  test('fires at the expected average rate, scheduled ahead on the audio clock', () => {
    const { fake, kit } = kitWith(() => 0.5); // every gap = (min+max)/2 = 2 s
    const times: number[] = [];
    const s = new Scatter(kit, { min: 1, max: 3 }, (when) => times.push(when));
    for (let i = 0; i < 600; i++) { fake.advance(1 / 60); s.update(); }
    expect(times).toEqual([2, 4, 6, 8, 10]);
    expect(times.every((t) => t >= 0)).toBe(true);
  });

  test('rate 2 fires twice as often; rate 0 never', () => {
    const { fake, kit } = kitWith(() => 0.5);
    let n = 0;
    const s = new Scatter(kit, { min: 1, max: 3 }, () => { n++; });
    for (let i = 0; i < 600; i++) { fake.advance(1 / 60); s.update(2); }
    const fast = n;
    n = 0;
    for (let i = 0; i < 600; i++) { fake.advance(1 / 60); s.update(0); }
    expect(fast).toBeGreaterThanOrEqual(9);
    expect(n).toBe(0);
  });

  test('after a long gap it starts afresh instead of firing everything it missed', () => {
    const { fake, kit } = kitWith(() => 0.5);
    let n = 0;
    const s = new Scatter(kit, { min: 1, max: 3 }, () => { n++; });
    fake.advance(100);
    s.update();
    expect(n).toBeLessThanOrEqual(1);
  });

  test('events are never scheduled in the past', () => {
    const { fake, kit } = kitWith(() => 0);
    const times: number[] = [];
    const s = new Scatter(kit, { min: 0.01, max: 0.01 }, (when) => times.push(when));
    fake.advance(0.5);
    s.update();
    expect(Math.min(...times)).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...times)).toBeLessThan(0.5 + AUDIO.lookahead + 0.01);
  });
});

describe('SampleLoop', () => {
  test('plays the decoded file in a loop', async () => {
    const { fake, kit } = kitWith();
    const loop = new SampleLoop(kit, 'x.ogg', 0.5, async () => new ArrayBuffer(8));
    expect(await loop.ready).toBe(true);
    const src = fake.ofType<FakeBufferSource>('buffer-source')[0];
    expect(src.loop).toBe(true);
    expect(src.outputs.has(loop.output as never)).toBe(true);
  });

  test('a file that cannot load stays silent without throwing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { fake, kit } = kitWith();
    const loop = new SampleLoop(kit, 'missing.ogg', 0.5, async () => { throw new Error('404'); });
    expect(await loop.ready).toBe(false);
    expect(fake.ofType('buffer-source')).toHaveLength(0);
    warn.mockRestore();
  });

  test('disposed before decoding finishes: never starts', async () => {
    const { fake, kit } = kitWith();
    const loop = new SampleLoop(kit, 'x.ogg', 0.5, async () => new ArrayBuffer(8));
    loop.dispose();
    expect(await loop.ready).toBe(false);
    expect(fake.ofType('buffer-source')).toHaveLength(0);
  });
});

describe('Mix', () => {
  test('sums layers and disposes them together', () => {
    const { kit } = kitWith();
    const mix = new Mix(kit, 0.5);
    const bed = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 2000, gain: 0.1 }));
    expect((bed.output as unknown as FakeGain).outputs.has(mix.output as never)).toBe(true);
    mix.dispose();
    expect((bed.output as unknown as FakeGain).disconnected).toBe(true);
  });
});
