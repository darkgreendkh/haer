import type { Ambience } from '../../audio/AmbienceDirector';
import type { SoundKit } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { birdPhrase } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';
import { gustAt } from './grass';

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 2.8;

/** Seconds the heard gust lags the grass under your feet: running through gusts must not make the wind flicker. */
const GUST_SMOOTHING = 1.8;

/** Grassland: a light wind that swells with the gusts rolling over the grass where you stand, and far-off birds. */
export function createGrasslandAmbience(kit: SoundKit, gust: (x: number, z: number, t: number) => number = gustAt): Ambience {
  const mix = new Mix(kit, TRIM);
  const wind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 320, q: 0.6, gain: 0.05 }));
  const rustle = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 3200, gain: 0 }));
  const far = kit.filter('lowpass', 6000);
  far.connect(mix.output);
  const birds = new Scatter(kit, { min: 2.5, max: 8 }, (when) => {
    birdPhrase(kit, far, when, { pitch: kit.range(2600, 4200), gain: 0.045 });
  });

  let heard = 0;
  return {
    output: mix.output,
    update(frame: FrameContext) {
      const g = gust(frame.player.x, frame.player.z, frame.elapsed);
      heard += (g - heard) * (1 - Math.exp(-frame.dt / GUST_SMOOTHING));
      wind.set(0.04 + 0.08 * heard, 280 + 200 * heard, 0.6);
      rustle.set(0.012 * heard * heard, undefined, 0.6);
      birds.update();
    },
    dispose() {
      mix.dispose();
      far.disconnect();
    },
  };
}
