import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned, sendToReverb } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { AMBIENCE_LOOPS, WILDLIFE_POOLS, canFetchAudioAssets } from '../../audio/manifest';
import { AdaptiveSampleLoop, SamplePool } from '../../audio/samples';
import { birdPhrase } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';
import { gustAt } from './grass';

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 2.8;

/** Seconds the heard gust lags the grass under your feet: running through gusts must not make the wind flicker. */
const GUST_SMOOTHING = 1.8;

const BIRD_PANS = [-0.75, -0.38, 0, 0.38, 0.75] as const;

/** Grassland: a light real-wind recording that swells with the gusts rolling over the grass, and far-off songbirds. */
export function createGrasslandAmbience(kit: SoundKit, gust: (x: number, z: number, t: number) => number = gustAt): Ambience {
  const mix = new Mix(kit, TRIM);
  const wind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 320, q: 0.6, gain: 0.05 }));
  const rustle = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 3200, gain: 0 }));

  const realWind = canFetchAudioAssets()
    ? mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.grasslandWind, { gain: 0.1, lowpassHz: 1800, fadeSeconds: 1.0 }))
    : null;
  const birdPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.birds) : null;
  void birdPool?.preload();

  const far = kit.filter('lowpass', 5200);
  far.connect(mix.output);
  const farRev = sendToReverb(kit, far, 0.34);
  const birdLanes = BIRD_PANS.map((pan) => panned(kit, far, pan));
  const birds = new Scatter(kit, { min: 3.5, max: 9.5 }, (when) => {
    const lane = birdLanes[Math.floor(kit.rng() * birdLanes.length)];
    if (birdPool?.play(lane, when, { gain: 0.12, rateJitter: 0.05, gainJitter: 0.2 })) return;
    birdPhrase(kit, lane, when, { pitch: kit.range(2600, 4200), gain: 0.045 });
  });

  let heard = 0;
  let realMix = 0;
  return {
    output: mix.output,
    update(frame: FrameContext) {
      const g = gust(frame.player.x, frame.player.z, frame.elapsed);
      heard += (g - heard) * (1 - Math.exp(-frame.dt / GUST_SMOOTHING));
      if (realWind?.loaded) realMix = Math.min(1, realMix + frame.dt);
      const synthScale = 1 - realMix;

      wind.set((0.04 + 0.08 * heard) * synthScale, 280 + 200 * heard, 0.6);
      rustle.set(0.012 * heard * heard * synthScale, undefined, 0.6);
      realWind?.set((0.09 + 0.14 * heard) * realMix, 1400 + 3600 * heard, 0.6);
      birds.update();
    },
    dispose() {
      mix.dispose();
      for (const l of birdLanes) if (l !== far) l.disconnect();
      farRev?.disconnect();
      far.disconnect();
    },
  };
}
