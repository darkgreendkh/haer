import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { birdPhrase } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';
import { gustAt } from './grass';

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 2.8;

/** Grassland: wind that swells with the gusts rolling over the grass where you stand, and far-off birds. */
export function createGrasslandAmbience(kit: SoundKit, gust: (x: number, z: number, t: number) => number = gustAt): Ambience {
  const mix = new Mix(kit, TRIM);
  const wind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 420, q: 0.6, gain: 0.12 }));
  const rustle = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 3200, gain: 0 }));
  const far = kit.filter('lowpass', 6000);
  far.connect(mix.output);
  const birds = new Scatter(kit, { min: 2.5, max: 8 }, (when) => {
    birdPhrase(kit, far, when, { pitch: kit.range(2600, 4200), gain: 0.045 });
  });

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const g = gust(frame.player.x, frame.player.z, frame.elapsed);
      wind.set(0.1 + 0.3 * g, 360 + 420 * g, 0.4);
      rustle.set(0.04 * g * g, undefined, 0.4);
      birds.update();
    },
    dispose() {
      mix.dispose();
      far.disconnect();
    },
  };
}
