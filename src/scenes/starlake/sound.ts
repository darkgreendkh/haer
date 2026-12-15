import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { cricket, frog } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

/** Three crickets around you, each its own pitch and place. */
const CRICKETS = [
  { pitch: 4300, pan: -0.6, gain: 0.022 },
  { pitch: 4800, pan: 0.25, gain: 0.016 },
  { pitch: 5400, pan: 0.7, gain: 0.02 },
];

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 4.2;

/** Starlake: crickets, now and then a frog, water lapping softly at the shore, the still night air. */
export function createStarlakeAmbience(kit: SoundKit): Ambience {
  const mix = new Mix(kit, TRIM);
  const air = mix.add(new NoiseBed(kit, { color: 'pink', type: 'lowpass', frequency: 600, gain: 0.03 }));
  const water = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 450, gain: 0.04 }));
  const lap = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 1200, q: 0.7, gain: 0 }));
  const sfx = kit.gain(1);
  sfx.connect(mix.output);

  const pans: AudioNode[] = [];
  const crickets = CRICKETS.map((c) => {
    const out = panned(kit, sfx, c.pan);
    pans.push(out);
    return new Scatter(kit, { min: 0.3, max: 0.65 }, (when) => cricket(kit, out, when, { pitch: c.pitch, gain: c.gain }));
  });
  const frogOut = panned(kit, sfx, -0.2);
  const frogs = new Scatter(kit, { min: 3, max: 10 }, (when) => {
    frog(kit, frogOut, when, { pitch: kit.range(140, 220), gain: 0.05 });
  });

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const t = frame.elapsed;
      const l = wobble(t / 3.2, 3) * wobble(t / 1.3, 4);
      water.set(0.03 + 0.04 * l, 380 + 220 * l, 0.3);
      lap.set(0.014 * l, undefined, 0.2);
      air.set(0.03);
      // The crickets hush a little in waves, as a chorus does.
      const chorus = 0.6 + 0.4 * wobble(t / 9, 5);
      for (const c of crickets) c.update(chorus);
      frogs.update();
    },
    dispose() {
      mix.dispose();
      sfx.disconnect();
      frogOut.disconnect();
      for (const p of pans) p.disconnect();
    },
  };
}
