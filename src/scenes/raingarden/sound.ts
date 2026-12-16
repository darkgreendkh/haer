import type * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned, sendToReverb } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { AMBIENCE_LOOPS, WILDLIFE_POOLS, canFetchAudioAssets } from '../../audio/manifest';
import { AdaptiveSampleLoop, SamplePool } from '../../audio/samples';
import { drip, raindrop } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

export interface RaingardenSoundState {
  /** True inside the greenhouse: the rain goes muffled and patters on the glass. */
  isSheltered(p: THREE.Vector3Like): boolean;
}

/** Open-air rain wash cutoff, and the muffled one under glass. */
export const RAIN_OPEN_HZ = 2400;
export const RAIN_SHELTERED_HZ = 800;

/** Output trim, measured in the browser (see the plan 6a notes). */
const TRIM = 1.6;

const DRIP_PANS = [-0.65, -0.3, 0, 0.3, 0.65] as const;

/**
 * Rain garden: two real CC0 rain recordings — soft open-air rain on foliage outside, and real rain pattering on a
 * glass roof inside the greenhouse, crossfading smoothly as you step through the doorway — plus spatial eaves drips.
 */
export function createRaingardenAmbience(kit: SoundKit, state: RaingardenSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const wash = mix.add(new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: RAIN_OPEN_HZ, q: 0.5, gain: 0.1 }));
  const depth = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 500, gain: 0.05 }));

  const realOpen = canFetchAudioAssets()
    ? mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.rainOpen, { gain: 0, lowpassHz: 11000, fadeSeconds: 1.0 }))
    : null;
  const realGlass = canFetchAudioAssets()
    ? mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.rainGreenhouse, { gain: 0, lowpassHz: 5500, fadeSeconds: 1.0 }))
    : null;
  const dripPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.drips) : null;
  void dripPool?.preload();

  const sfx = kit.gain(1);
  sfx.connect(mix.output);
  const dripBus = kit.gain(1);
  dripBus.connect(mix.output);
  const dripRev = sendToReverb(kit, dripBus, 0.28);
  const dripLanes = DRIP_PANS.map((pan) => panned(kit, dripBus, pan));

  let sheltered = false;
  let lastSheltered: boolean | null = null;
  let realMix = 0;

  // Fallback synthetic patter while real CC0 rain loops are still loading.
  const patter = new Scatter(kit, { min: 0.016, max: 0.072 }, (when) => {
    if (realMix > 0.8) return;
    const scale = 1 - realMix;
    if (sheltered) raindrop(kit, sfx, when, { low: 2200, high: 4800, q: 2.8, gain: 0.02 * scale });
    else raindrop(kit, sfx, when, { low: 1000, high: 3600, q: 0.9, gain: 0.028 * scale });
  });
  const drips = new Scatter(kit, { min: 0.9, max: 2.6 }, (when) => {
    const lane = dripLanes[Math.floor(kit.rng() * dripLanes.length)];
    if (dripPool?.play(lane, when, { gain: sheltered ? 0.05 : 0.12, rateJitter: 0.14, gainJitter: 0.25 })) return;
    drip(kit, lane, when, { pitch: kit.range(500, 1000), gain: sheltered ? 0.01 : 0.025 });
  });

  return {
    output: mix.output,
    update(frame: FrameContext) {
      sheltered = state.isSheltered(frame.player);
      if (sheltered !== lastSheltered) {
        lastSheltered = sheltered;
        kit.setSpace?.(sheltered ? 'greenhouse' : 'outdoor', 0.45);
      }
      if (realOpen?.loaded && realGlass?.loaded) realMix = Math.min(1, realMix + frame.dt);
      const synthScale = 1 - realMix;

      wash.set((sheltered ? 0.08 : 0.1) * synthScale, sheltered ? RAIN_SHELTERED_HZ : RAIN_OPEN_HZ, 0.25);
      depth.set((sheltered ? 0.06 : 0.05) * synthScale, undefined, 0.25);
      realOpen?.set((sheltered ? 0.03 : 0.44) * realMix, sheltered ? 900 : 11000, 0.35);
      realGlass?.set((sheltered ? 0.24 : 0) * realMix, 5200, 0.35);

      patter.update(sheltered ? 0.6 : 1);
      drips.update();
    },
    dispose() {
      mix.dispose();
      for (const l of dripLanes) if (l !== dripBus) l.disconnect();
      dripRev?.disconnect();
      dripBus.disconnect();
      sfx.disconnect();
    },
  };
}
