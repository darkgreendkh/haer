import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned, sendToReverb, smoothstep, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { AMBIENCE_LOOPS, WILDLIFE_POOLS, canFetchAudioAssets } from '../../audio/manifest';
import { AdaptiveSampleLoop, SamplePool } from '../../audio/samples';
import { bell, birdPhrase, gull } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

/** One small wave over its cycle u in [0, 1): it swells against the quay, then slips back with a soft fizz. */
export function waveShape(u: number): { swell: number; fizz: number } {
  const swell = smoothstep(0, 0.45, u) * (1 - smoothstep(0.5, 0.85, u));
  const fizz = smoothstep(0.45, 0.6, u) * (1 - smoothstep(0.6, 1, u));
  return { swell, fizz };
}

/** Seconds per small wave on a calm sunny day. */
export const WAVE_PERIOD = { min: 4, max: 6.5 };

/** Output trim, measured in the browser (see the plan 6a notes). */
const TRIM = 2.6;

const PANS = [-0.72, -0.35, 0, 0.35, 0.72] as const;

/**
 * Seaside on a bright, calm day: gentle real ocean waves lapping at the quay, sparrows in the lanes,
 * distant gulls, and once in a long while a far harbor bell.
 */
export function createSeasideAmbience(kit: SoundKit): Ambience {
  const mix = new Mix(kit, TRIM);
  const lap = mix.add(new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: 500, q: 0.6, gain: 0.02 }));
  const fizz = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 3500, gain: 0 }));
  const breeze = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 900, q: 0.5, gain: 0.006 }));

  const realWaves = canFetchAudioAssets()
    ? mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.seasideWaves, { gain: 0.14, lowpassHz: 4200, fadeSeconds: 1.0 }))
    : null;
  const sparrowPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.sparrows) : null;
  const gullPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.gulls) : null;
  void sparrowPool?.preload();
  void gullPool?.preload();

  const near = kit.filter('lowpass', 7200);
  near.connect(mix.output);
  const nearRev = sendToReverb(kit, near, 0.2);
  const sparrowLanes = PANS.map((pan) => panned(kit, near, pan));

  const far = kit.filter('lowpass', 4600);
  far.connect(mix.output);
  const farRev = sendToReverb(kit, far, 0.38);
  const farLanes = PANS.map((pan) => panned(kit, far, pan));

  const sparrows = new Scatter(kit, { min: 5, max: 12 }, (when) => {
    const lane = sparrowLanes[Math.floor(kit.rng() * sparrowLanes.length)];
    if (sparrowPool?.play(lane, when, { gain: 0.085, rateJitter: 0.06, gainJitter: 0.2 })) return;
    birdPhrase(kit, lane, when, { pitch: kit.range(3800, 5200), gain: 0.03 });
  });
  const gulls = new Scatter(kit, { min: 14, max: 32 }, (when) => {
    const lane = farLanes[Math.floor(kit.rng() * farLanes.length)];
    if (gullPool?.play(lane, when, { gain: 0.095, rateJitter: 0.06, gainJitter: 0.2 })) return;
    gull(kit, lane, when, { gain: 0.03 });
  });
  const bells = new Scatter(kit, { min: 60, max: 120 }, (when) => {
    const lane = farLanes[Math.floor(kit.rng() * farLanes.length)];
    bell(kit, lane, when, { pitch: 523, gain: 0.015, decay: 4 });
  });

  let waveStart = kit.now - kit.range(0, 3);
  let period = kit.range(WAVE_PERIOD.min, WAVE_PERIOD.max);
  let realMix = 0;

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const now = kit.now;
      if (now - waveStart > period * 3) waveStart = now; // back from a hidden tab
      while (now - waveStart >= period) {
        waveStart += period;
        period = kit.range(WAVE_PERIOD.min, WAVE_PERIOD.max);
      }
      if (realWaves?.loaded) realMix = Math.min(1, realMix + frame.dt);
      const synthScale = 1 - realMix;
      const w = waveShape((now - waveStart) / period);
      lap.set((0.012 + 0.028 * w.swell) * synthScale, 360 + 360 * w.swell, 0.2);
      fizz.set(0.004 * w.fizz * synthScale, undefined, 0.2);
      breeze.set((0.003 + 0.003 * wobble(frame.elapsed * 0.2, 9)) * synthScale, undefined, 0.8);
      realWaves?.set((0.065 + 0.028 * w.swell) * realMix, 2600 + 1800 * w.swell, 0.35);
      sparrows.update();
      gulls.update();
      bells.update();
    },
    dispose() {
      mix.dispose();
      for (const l of sparrowLanes) if (l !== near) l.disconnect();
      for (const l of farLanes) if (l !== far) l.disconnect();
      nearRev?.disconnect();
      farRev?.disconnect();
      near.disconnect();
      far.disconnect();
    },
  };
}
