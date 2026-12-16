import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { AudioEngine } from '../../src/audio/AudioEngine';
import { distanceCutoff, spatialPan } from '../../src/audio/kit';
import { ReverbUnit, SPACE_SPECS, buildImpulseResponse, type SpacePreset } from '../../src/audio/reverb';
import { FakeAudioContext, type FakeFilter, type FakeGain } from '../helpers/fakeAudio';

describe('buildImpulseResponse', () => {
  test.each(['outdoor', 'hall', 'room', 'greenhouse'] as SpacePreset[])(
    '%s generates a normalised stereo IR cached per context',
    (preset) => {
      const fake = new FakeAudioContext(8000);
      const ctx = fake as unknown as AudioContext;
      const ir = buildImpulseResponse(ctx, preset);
      expect(ir.numberOfChannels).toBe(2);
      expect(ir.length).toBeGreaterThan(256);
      expect(buildImpulseResponse(ctx, preset)).toBe(ir);

      // Tail decays toward zero by the end of the buffer.
      const ch0 = ir.getChannelData(0);
      const startEnergy = ch0.slice(0, Math.floor(ch0.length * 0.25)).reduce((s, x) => s + x * x, 0);
      const endEnergy = ch0.slice(Math.floor(ch0.length * 0.75)).reduce((s, x) => s + x * x, 0);
      expect(endEnergy).toBeLessThan(startEnergy * 0.15);
    },
  );
});

describe('ReverbUnit', () => {
  test('crossfades smoothly when switching spaces without leaving both wet', () => {
    const fake = new FakeAudioContext(8000);
    const rev = new ReverbUnit(fake as unknown as AudioContext, 'outdoor');
    const convolvers = fake.ofType('convolver');
    expect(convolvers).toHaveLength(2);
    expect(rev.preset).toBe('outdoor');

    const slotGains = fake.ofType<FakeGain>('gain').slice(2, 4);
    expect(slotGains[0].gain.value).toBeCloseTo(SPACE_SPECS.outdoor.wet, 5);
    expect(slotGains[1].gain.value).toBe(0);

    rev.setSpace('hall', 0.5);
    expect(rev.preset).toBe('hall');
    fake.advance(0.6);
    expect(slotGains[0].gain.value).toBeCloseTo(0, 5);
    expect(slotGains[1].gain.value).toBeCloseTo(SPACE_SPECS.hall.wet, 5);

    rev.dispose();
    expect((rev.input as unknown as FakeGain).disconnected).toBe(true);
    expect((rev.output as unknown as FakeGain).disconnected).toBe(true);
  });
});

describe('AudioEngine EQ and space integration', () => {
  test('inserts warm anti-fatigue EQ filters and reverb bus on unlock', () => {
    const fake = new FakeAudioContext();
    const engine = new AudioEngine({ createContext: () => fake as unknown as AudioContext, doc: null });
    engine.setSpace('hall'); // safe before unlock
    engine.unlock();
    const filters = fake.ofType<FakeFilter>('filter');
    expect(filters.map((f) => f.type)).toEqual(['highpass', 'peaking', 'highshelf']);
    expect(engine.space).toBe('hall');
    expect(engine.reverbInput()).not.toBeNull();
    engine.setSpace('greenhouse', 0.4);
    expect(engine.space).toBe('greenhouse');
    engine.dispose();
    expect(engine.reverbInput()).toBeNull();
  });
});

describe('spatial helpers', () => {
  test('spatialPan returns positive right, negative left, and zero straight ahead', () => {
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 1.6, 0);
    cam.lookAt(0, 1.6, -10);
    cam.updateMatrixWorld(true);

    expect(spatialPan({ x: 0, y: 0, z: 0 }, cam, { x: 5, y: 0, z: 0 })).toBeGreaterThan(0.7);
    expect(spatialPan({ x: 0, y: 0, z: 0 }, cam, { x: -5, y: 0, z: 0 })).toBeLessThan(-0.7);
    expect(Math.abs(spatialPan({ x: 0, y: 0, z: 0 }, cam, { x: 0, y: 0, z: -5 }))).toBeLessThan(0.01);
  });

  test('distanceCutoff drops smoothly with distance', () => {
    const near = distanceCutoff(0.5);
    const mid = distanceCutoff(8);
    const far = distanceCutoff(30);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
  });
});
