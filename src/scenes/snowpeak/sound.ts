import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { flap } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

export interface SnowpeakSoundState {
  /** 1 calm .. 3 in a gust (the snowpeak wind shared with the drift and the prayer flags). */
  windStrength(): number;
}

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 4.0;

/** Snow peak: a low mountain rumble, wind and a thin whistle that rise with each gust, prayer flags snapping. */
export function createSnowpeakAmbience(kit: SoundKit, state: SnowpeakSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const low = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 160, gain: 0.08 }));
  const wind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 280, q: 0.7, gain: 0.1 }));
  const whistle = mix.add(new NoiseBed(kit, { color: 'white', type: 'bandpass', frequency: 900, q: 14, gain: 0 }));
  const sfx = kit.gain(1);
  sfx.connect(mix.output);
  const flaps = new Scatter(kit, { min: 1.2, max: 3.5 }, (when) => flap(kit, sfx, when, { gain: 0.04 }));

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const s = Math.min(3, Math.max(1, state.windStrength()));
      const e = s - 1; // 0 calm .. 2 gust
      const drift = wobble(frame.elapsed * 0.4, 11);
      low.set(0.08 + 0.04 * e, undefined, 0.4);
      wind.set(0.1 + 0.12 * e + 0.03 * drift, 260 + 220 * e + 60 * drift, 0.35);
      whistle.set(0.012 * Math.max(0, s - 1.3), 850 + 500 * e + 120 * drift, 0.35);
      flaps.update(0.4 * s);
    },
    dispose() {
      mix.dispose();
      sfx.disconnect();
    },
  };
}
