import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, smoothstep, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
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

/**
 * Seaside on a bright, calm day: small waves lapping at the quay every few seconds, the faintest breeze, sparrows in
 * the lanes, gulls now and then, and once in a long while a far bell. No roar of surf, no wind.
 */
export function createSeasideAmbience(kit: SoundKit): Ambience {
  const mix = new Mix(kit, TRIM);
  const lap = mix.add(new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: 500, q: 0.6, gain: 0.02 }));
  const fizz = mix.add(new NoiseBed(kit, { color: 'white', type: 'highpass', frequency: 3500, gain: 0 }));
  const breeze = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 900, q: 0.5, gain: 0.006 }));
  const far = kit.filter('lowpass', 5000);
  far.connect(mix.output);
  const sparrows = new Scatter(kit, { min: 4, max: 11 }, (when) => {
    birdPhrase(kit, mix.output, when, { pitch: kit.range(3800, 5200), gain: 0.03 });
  });
  const gulls = new Scatter(kit, { min: 12, max: 30 }, (when) => gull(kit, far, when, { gain: 0.03 }));
  const bells = new Scatter(kit, { min: 60, max: 120 }, (when) => bell(kit, far, when, { pitch: 523, gain: 0.015, decay: 4 }));

  let waveStart = kit.now - kit.range(0, 3);
  let period = kit.range(WAVE_PERIOD.min, WAVE_PERIOD.max);

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const now = kit.now;
      if (now - waveStart > period * 3) waveStart = now; // back from a hidden tab
      while (now - waveStart >= period) {
        waveStart += period;
        period = kit.range(WAVE_PERIOD.min, WAVE_PERIOD.max);
      }
      const w = waveShape((now - waveStart) / period);
      lap.set(0.02 + 0.05 * w.swell, 380 + 420 * w.swell, 0.2);
      fizz.set(0.008 * w.fizz, undefined, 0.2);
      breeze.set(0.004 + 0.004 * wobble(frame.elapsed * 0.2, 9), undefined, 0.8);
      sparrows.update();
      gulls.update();
      bells.update();
    },
    dispose() {
      mix.dispose();
      far.disconnect();
    },
  };
}
