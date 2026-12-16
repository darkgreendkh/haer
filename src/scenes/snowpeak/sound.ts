import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned, sendToReverb, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { AMBIENCE_LOOPS, WILDLIFE_POOLS, canFetchAudioAssets } from '../../audio/manifest';
import { AdaptiveSampleLoop, SamplePool } from '../../audio/samples';
import { flap } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

export interface SnowpeakSoundState {
  /** 1 calm .. 3 in a gust (the snowpeak wind shared with the drift and the prayer flags). */
  windStrength(): number;
}

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 4.0;

const FLAG_PANS = [-0.55, -0.25, 0, 0.25, 0.55] as const;

/** Snow peak: real high-altitude cold mountain wind rising with gusts, and real cloth prayer flags snapping. */
export function createSnowpeakAmbience(kit: SoundKit, state: SnowpeakSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const low = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 160, gain: 0.08 }));
  const wind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 280, q: 0.7, gain: 0.1 }));
  // Softer Q (4.2 instead of a shrill Q=14) over pink noise gives a broad alpine ridge rush without ear-fatiguing whistling.
  const whistle = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 650, q: 4.2, gain: 0 }));

  const realWind = canFetchAudioAssets()
    ? mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.snowpeakWind, { gain: 0.1, lowpassHz: 2400, fadeSeconds: 1.0 }))
    : null;
  const flagPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.flags) : null;
  void flagPool?.preload();

  const sfx = kit.gain(1);
  sfx.connect(mix.output);
  const flagRev = sendToReverb(kit, sfx, 0.24);
  const flagLanes = FLAG_PANS.map((pan) => panned(kit, sfx, pan));
  const flaps = new Scatter(kit, { min: 1.4, max: 3.8 }, (when) => {
    const lane = flagLanes[Math.floor(kit.rng() * flagLanes.length)];
    if (flagPool?.play(lane, when, { gain: 0.085, rateJitter: 0.08, gainJitter: 0.2 })) return;
    flap(kit, lane, when, { gain: 0.04 });
  });

  let realMix = 0;

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const s = Math.min(3, Math.max(1, state.windStrength()));
      const e = s - 1; // 0 calm .. 2 gust
      const drift = wobble(frame.elapsed * 0.4, 11);
      if (realWind?.loaded) realMix = Math.min(1, realMix + frame.dt);
      const synthScale = 1 - realMix;

      low.set((0.08 + 0.04 * e) * synthScale, undefined, 0.4);
      wind.set((0.1 + 0.12 * e + 0.03 * drift) * synthScale, 260 + 220 * e + 60 * drift, 0.35);
      whistle.set(0.01 * Math.max(0, s - 1.35) * synthScale, 620 + 360 * e + 90 * drift, 0.35);
      realWind?.set((0.09 + 0.08 * e + 0.02 * drift) * realMix, 1100 + 1800 * e + 300 * drift, 0.35);
      flaps.update(0.4 * s);
    },
    dispose() {
      mix.dispose();
      for (const l of flagLanes) if (l !== sfx) l.disconnect();
      flagRev?.disconnect();
      sfx.disconnect();
    },
  };
}
