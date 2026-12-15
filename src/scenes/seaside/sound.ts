import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, smoothstep } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { bell, gull } from '../../audio/voices';

/** One wave over its cycle u in [0, 1): the swell rising, the break, the wash running back. Each part in [0, 1]. */
export function waveShape(u: number): { swell: number; crash: number; wash: number } {
  const swell = smoothstep(0, 0.55, u) * (1 - smoothstep(0.62, 0.9, u));
  const crash = Math.exp(-(((u - 0.6) / 0.06) ** 2));
  const wash = smoothstep(0.6, 0.7, u) * (1 - smoothstep(0.7, 1, u));
  return { swell, crash, wash };
}

/** Seconds per wave: about ten, never quite the same twice. */
export const WAVE_PERIOD = { min: 8.5, max: 11.5 };

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 2.2;

/** Seaside: waves about every ten seconds (swell, break, the hiss of the wash), gulls, and now and then a far bell. */
export function createSeasideAmbience(kit: SoundKit): Ambience {
  const mix = new Mix(kit, TRIM);
  const body = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 300, gain: 0.1 }));
  const surf = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 900, q: 0.5, gain: 0.02 }));
  const wash = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 2600, gain: 0 }));
  const far = kit.filter('lowpass', 5000);
  far.connect(mix.output);
  const gulls = new Scatter(kit, { min: 7, max: 18 }, (when) => gull(kit, far, when, { gain: 0.035 }));
  const bells = new Scatter(kit, { min: 40, max: 90 }, (when) => bell(kit, far, when, { pitch: 523, gain: 0.02, decay: 4 }));

  let waveStart = kit.now - kit.range(0, 4);
  let period = kit.range(WAVE_PERIOD.min, WAVE_PERIOD.max);

  return {
    output: mix.output,
    update() {
      const now = kit.now;
      if (now - waveStart > period * 3) waveStart = now; // back from a hidden tab
      while (now - waveStart >= period) {
        waveStart += period;
        period = kit.range(WAVE_PERIOD.min, WAVE_PERIOD.max);
      }
      const w = waveShape((now - waveStart) / period);
      body.set(0.1 + 0.1 * w.swell + 0.08 * w.crash, 250 + 450 * w.swell + 400 * w.crash, 0.25);
      surf.set(0.02 + 0.05 * w.swell + 0.14 * w.crash, undefined, 0.12);
      wash.set(0.05 * w.wash, undefined, 0.3);
      gulls.update();
      bells.update();
    },
    dispose() {
      mix.dispose();
      far.disconnect();
    },
  };
}
