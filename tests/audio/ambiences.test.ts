import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import type { Ambience } from '../../src/audio/AmbienceDirector';
import { createKit, type SoundKit } from '../../src/audio/kit';
import { mulberry32 } from '../../src/core/random';
import type { FrameContext } from '../../src/core/GameScene';
import { gustAt } from '../../src/scenes/grassland/grass';
import { createGrasslandAmbience } from '../../src/scenes/grassland/sound';
import { CLOCK_POS, FIREPLACE_POS } from '../../src/scenes/interior/hall';
import { createInteriorAmbience, falloff } from '../../src/scenes/interior/sound';
import { RAIN_OPEN_HZ, RAIN_SHELTERED_HZ, createRaingardenAmbience } from '../../src/scenes/raingarden/sound';
import { WAVE_PERIOD, createSeasideAmbience, waveShape } from '../../src/scenes/seaside/sound';
import { createSnowpeakAmbience } from '../../src/scenes/snowpeak/sound';
import { createStarlakeAmbience } from '../../src/scenes/starlake/sound';
import { FakeAudioContext, type FakeBufferSource, type FakeFilter, type FakeGain, type FakeOscillator } from '../helpers/fakeAudio';

function rig() {
  const fake = new FakeAudioContext();
  const kit = createKit(fake as unknown as AudioContext, mulberry32(5));
  const frame: FrameContext = { dt: 1 / 60, elapsed: 0, player: new THREE.Vector3(), camera: new THREE.PerspectiveCamera() };
  /** Runs `seconds` of frames. */
  const run = (amb: Ambience, seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      fake.advance(1 / 60);
      frame.elapsed += 1 / 60;
      amb.update(frame);
    }
  };
  const oneShots = () => fake.ofType<FakeOscillator>('oscillator').length + fake.ofType<FakeBufferSource>('buffer-source').filter((s) => !s.loop).length;
  return { fake, kit, frame, run, oneShots };
}

const interiorState = (level: { v: number }) => ({
  fireLevel: () => level.v,
  fireplace: FIREPLACE_POS,
  clock: CLOCK_POS,
  upstairsY: 4.8,
  terraceY: 9,
});

const ALL: Array<[string, (kit: SoundKit) => Ambience]> = [
  ['grassland', (k) => createGrasslandAmbience(k)],
  ['interior', (k) => createInteriorAmbience(k, interiorState({ v: 1 }))],
  ['seaside', (k) => createSeasideAmbience(k)],
  ['starlake', (k) => createStarlakeAmbience(k)],
  ['raingarden', (k) => createRaingardenAmbience(k, { isSheltered: () => false })],
  ['snowpeak', (k) => createSnowpeakAmbience(k, { windStrength: () => 1 })],
];

describe.each(ALL)('%s ambience', (_id, make) => {
  test('builds, runs a minute of frames, and releases every looping source', () => {
    const { fake, kit, run } = rig();
    const amb = make(kit);
    run(amb, 60);
    const loops = fake.ofType<FakeBufferSource>('buffer-source').filter((s) => s.loop);
    expect(loops.length).toBeGreaterThan(0);
    expect(loops.every((s) => s.stoppedAt === null)).toBe(true);
    amb.dispose();
    expect(loops.every((s) => s.stoppedAt !== null)).toBe(true);
    expect((amb.output as unknown as FakeGain).disconnected).toBe(true);
  });

  test('stays gentle: every bed gain stays well under full scale', () => {
    const { fake, kit, run } = rig();
    const amb = make(kit);
    run(amb, 30);
    for (const g of fake.ofType<FakeGain>('gain')) {
      if (g === (amb.output as unknown as FakeGain)) continue;
      expect(g.gain.value).toBeLessThanOrEqual(1);
    }
  });
});

describe('scene-driven sound', () => {
  test('grassland gust twin stays in [0, 1] and actually varies', () => {
    let lo = 1, hi = 0;
    for (let t = 0; t < 60; t += 0.25) {
      const g = gustAt(3, -7, t);
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThanOrEqual(1);
      lo = Math.min(lo, g);
      hi = Math.max(hi, g);
    }
    expect(hi - lo).toBeGreaterThan(0.5);
  });

  test('grassland wind is louder in a gust than in a lull', () => {
    const { fake, kit, run } = rig();
    let g = 0;
    const amb = createGrasslandAmbience(kit, () => g);
    run(amb, 2);
    const wind = fake.ofType<FakeGain>('gain')[1]; // mix output is [0], wind bed next
    const lull = wind.gain.value;
    g = 1;
    run(amb, 2);
    expect(wind.gain.value).toBeGreaterThan(lull * 2);
  });

  test('interior: feeding the fire makes it crackle more often', () => {
    const count = (level: number) => {
      const { kit, run, oneShots, frame } = rig();
      frame.player.set(FIREPLACE_POS.x + 1.5, 0, FIREPLACE_POS.z);
      const amb = createInteriorAmbience(kit, interiorState({ v: level }));
      run(amb, 60);
      return oneShots();
    };
    expect(count(3)).toBeGreaterThan(count(1) * 1.4);
  });

  test('interior: the fire fades with distance and upstairs', () => {
    expect(falloff(0, 3)).toBe(1);
    expect(falloff(3, 3)).toBeCloseTo(0.5, 5);
    expect(falloff(12, 3)).toBeLessThan(0.1);
    const rumbleAt = (pos: THREE.Vector3) => {
      const { fake, kit, run, frame } = rig();
      frame.player.copy(pos);
      const amb = createInteriorAmbience(kit, interiorState({ v: 3 }));
      run(amb, 3);
      return fake.ofType<FakeGain>('gain')[2].gain.value; // mix, room, rumble
    };
    const near = rumbleAt(new THREE.Vector3(FIREPLACE_POS.x + 1, 0, FIREPLACE_POS.z));
    const across = rumbleAt(new THREE.Vector3(5, 0, -2));
    const upstairs = rumbleAt(new THREE.Vector3(FIREPLACE_POS.x + 1, 4.8, FIREPLACE_POS.z));
    expect(across).toBeLessThan(near * 0.3);
    expect(upstairs).toBeLessThan(near * 0.3);
  });

  test('interior: the clock ticks once a second', () => {
    const { kit, run, frame, fake } = rig();
    frame.player.set(CLOCK_POS.x - 1, 0, CLOCK_POS.z);
    const amb = createInteriorAmbience(kit, { ...interiorState({ v: 1 }), fireplace: { x: 1000, y: 0, z: 0 } });
    run(amb, 10);
    // Each tick is one triangle oscillator (the click is noise).
    const ticks = fake.ofType<FakeOscillator>('oscillator').filter((o) => o.type === 'triangle');
    expect(ticks.length).toBeGreaterThanOrEqual(9);
    expect(ticks.length).toBeLessThanOrEqual(11);
  });

  test('seaside: a wave swells, breaks and washes back, about every ten seconds', () => {
    const peak = (k: 'swell' | 'crash' | 'wash') => {
      let best = 0, at = 0;
      for (let u = 0; u < 1; u += 0.005) { const v = waveShape(u)[k]; if (v > best) { best = v; at = u; } }
      return at;
    };
    expect(peak('swell')).toBeLessThan(peak('crash'));
    expect(peak('crash')).toBeLessThan(peak('wash'));
    expect(waveShape(0).crash).toBeLessThan(0.01);
    expect((WAVE_PERIOD.min + WAVE_PERIOD.max) / 2).toBeCloseTo(10, 0);
  });

  test('raingarden: under the glass the rain goes muffled', () => {
    const { fake, kit, run } = rig();
    let inside = false;
    const amb = createRaingardenAmbience(kit, { isSheltered: () => inside });
    const rain = () => fake.ofType<FakeFilter>('filter')[0];
    run(amb, 2);
    expect(rain().frequency.value).toBeCloseTo(RAIN_OPEN_HZ, -2);
    inside = true;
    run(amb, 2);
    expect(rain().frequency.value).toBeCloseTo(RAIN_SHELTERED_HZ, -1);
  });

  test('snowpeak: wind is louder and the flags busier in a gust', () => {
    const at = (strength: number) => {
      const { fake, kit, run, oneShots } = rig();
      const amb = createSnowpeakAmbience(kit, { windStrength: () => strength });
      run(amb, 60);
      return { wind: fake.ofType<FakeGain>('gain')[2].gain.value, flaps: oneShots() };
    };
    const calm = at(1);
    const gust = at(3);
    expect(gust.wind).toBeGreaterThan(calm.wind * 2);
    expect(gust.flaps).toBeGreaterThan(calm.flaps * 2);
  });
});
