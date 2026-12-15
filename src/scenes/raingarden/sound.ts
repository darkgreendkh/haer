import type * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { drip } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

export interface RaingardenSoundState {
  /** True inside the greenhouse: the rain goes muffled and patters on the glass. */
  isSheltered(p: THREE.Vector3Like): boolean;
}

/** Open-air rain filter cutoff, and the muffled one under glass. */
export const RAIN_OPEN_HZ = 7000;
export const RAIN_SHELTERED_HZ = 900;

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 2.1;

/** Rain garden: steady rain and drips from the eaves; under the greenhouse glass, muffled rain pattering on the roof. */
export function createRaingardenAmbience(kit: SoundKit, state: RaingardenSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const rain = mix.add(new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: RAIN_OPEN_HZ, gain: 0.16 }));
  const hiss = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 4000, gain: 0.035 }));
  const glass = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 3200, q: 2, gain: 0 }));
  const sfx = kit.gain(1);
  sfx.connect(mix.output);

  let sheltered = false;
  const drips = new Scatter(kit, { min: 0.25, max: 1.2 }, (when) => {
    drip(kit, sfx, when, { pitch: kit.range(500, 1100), gain: sheltered ? 0.012 : 0.035 });
  });

  return {
    output: mix.output,
    update(frame: FrameContext) {
      sheltered = state.isSheltered(frame.player);
      const s = sheltered ? 1 : 0;
      rain.set(0.16 - 0.04 * s, sheltered ? RAIN_SHELTERED_HZ : RAIN_OPEN_HZ, 0.25);
      hiss.set(0.035 - 0.031 * s, undefined, 0.25);
      glass.set(0.025 * s, undefined, 0.25);
      drips.update();
    },
    dispose() {
      mix.dispose();
      sfx.disconnect();
    },
  };
}
