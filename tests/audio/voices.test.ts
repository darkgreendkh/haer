import { describe, expect, test } from 'vitest';
import { createKit } from '../../src/audio/kit';
import * as V from '../../src/audio/voices';
import { mulberry32 } from '../../src/core/random';
import { FakeAudioContext, type FakeBufferSource, type FakeGain, type FakeOscillator } from '../helpers/fakeAudio';

const VOICES: Array<[string, (kit: ReturnType<typeof createKit>, out: AudioNode, when: number) => void]> = [
  ['birdPhrase', (k, o, w) => V.birdPhrase(k, o, w, { pitch: 3000, gain: 0.1 })],
  ['gull', (k, o, w) => V.gull(k, o, w, { gain: 0.1 })],
  ['cricket', (k, o, w) => V.cricket(k, o, w, { pitch: 4400, gain: 0.1 })],
  ['frog', (k, o, w) => V.frog(k, o, w, { pitch: 180, gain: 0.1 })],
  ['crackle', (k, o, w) => V.crackle(k, o, w, { gain: 0.1 })],
  ['tick', (k, o, w) => V.tick(k, o, w, { pitch: 2400, gain: 0.1 })],
  ['drip', (k, o, w) => V.drip(k, o, w, { pitch: 700, gain: 0.1 })],
  ['bell', (k, o, w) => V.bell(k, o, w, { pitch: 392, gain: 0.1, decay: 3 })],
  ['flap', (k, o, w) => V.flap(k, o, w, { gain: 0.1 })],
  ['pop', (k, o, w) => V.pop(k, o, w, { gain: 0.1 })],
  ['sizzle', (k, o, w) => V.sizzle(k, o, w, { gain: 0.1 })],
  ['raindrop', (k, o, w) => V.raindrop(k, o, w, { low: 1500, high: 5000, q: 1.5, gain: 0.1 })],
];

describe.each(VOICES)('%s', (_name, play) => {
  test('starts no earlier than asked, stops itself, and stays under its gain', () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(9));
    const out = kit.gain(1);
    play(kit, out, 5);
    const sources = [...fake.ofType<FakeOscillator>('oscillator'), ...fake.ofType<FakeBufferSource>('buffer-source')];
    expect(sources.length).toBeGreaterThan(0);
    for (const s of sources) {
      expect(s.startedAt).toBeGreaterThanOrEqual(5);
      expect(s.stoppedAt).toBeGreaterThan(s.startedAt!);
      expect(s.stoppedAt! - 5).toBeLessThan(6); // nothing rings on for long
    }
    // Envelope peaks never exceed the voice gain.
    for (const g of fake.ofType<FakeGain>('gain')) {
      if (g === (out as unknown as FakeGain)) continue;
      for (let t = 5; t < 9; t += 0.002) expect(g.gain.at(t)).toBeLessThanOrEqual(1.0001);
    }
    const envPeak = Math.max(...fake.ofType<FakeGain>('gain')
      .filter((g) => g !== (out as unknown as FakeGain) && g.gain.events.length > 0)
      .flatMap((g) => g.gain.events.map((e) => ('value' in e ? e.value : 0))));
    expect(envPeak).toBeLessThanOrEqual(0.1 + 1e-9);
  });

  test('disconnects its nodes when a source ends', () => {
    const fake = new FakeAudioContext();
    const kit = createKit(fake as unknown as AudioContext, mulberry32(10));
    play(kit, kit.gain(1), 0);
    const sources = [...fake.ofType<FakeOscillator>('oscillator'), ...fake.ofType<FakeBufferSource>('buffer-source')];
    for (const s of sources) s.onended?.();
    for (const s of sources) expect(s.disconnected).toBe(true);
  });
});
