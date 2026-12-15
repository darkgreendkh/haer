import type * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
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

/**
 * Rain garden, like a rain-noise recording: a warm, soft wash (no harsh hiss) with the close patter of countless
 * drops on leaves and gravel, and now and then a drip from the eaves. Under the greenhouse glass the wash goes
 * muffled and the drops turn into a light, brighter tapping on the roof.
 */
export function createRaingardenAmbience(kit: SoundKit, state: RaingardenSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const wash = mix.add(new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: RAIN_OPEN_HZ, q: 0.5, gain: 0.1 }));
  const depth = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 500, gain: 0.05 }));
  const sfx = kit.gain(1);
  sfx.connect(mix.output);

  let sheltered = false;
  // About 30 drops a second close by.
  const patter = new Scatter(kit, { min: 0.01, max: 0.055 }, (when) => {
    if (sheltered) raindrop(kit, sfx, when, { low: 3000, high: 6000, q: 5, gain: 0.025 });
    else raindrop(kit, sfx, when, { low: 1200, high: 4500, q: 1.2, gain: 0.04 });
  });
  const drips = new Scatter(kit, { min: 0.8, max: 2.5 }, (when) => {
    drip(kit, sfx, when, { pitch: kit.range(500, 1000), gain: sheltered ? 0.01 : 0.025 });
  });

  return {
    output: mix.output,
    update(frame: FrameContext) {
      sheltered = state.isSheltered(frame.player);
      wash.set(sheltered ? 0.08 : 0.1, sheltered ? RAIN_SHELTERED_HZ : RAIN_OPEN_HZ, 0.25);
      depth.set(sheltered ? 0.06 : 0.05, undefined, 0.25);
      patter.update(sheltered ? 0.6 : 1);
      drips.update();
    },
    dispose() {
      mix.dispose();
      sfx.disconnect();
    },
  };
}
