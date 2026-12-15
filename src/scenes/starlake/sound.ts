import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned } from '../../audio/kit';
import { Mix, Scatter } from '../../audio/layers';
import { cricket, frog } from '../../audio/voices';

/** Three crickets around you, each its own pitch and place. */
const CRICKETS = [
  { pitch: 4300, pan: -0.6, gain: 0.02 },
  { pitch: 4800, pan: 0.25, gain: 0.014 },
  { pitch: 5400, pan: 0.7, gain: 0.018 },
];

/** Output trim, measured in the browser (see the plan 6a notes). */
const TRIM = 3;

/** A cricket that sings in bouts: a few seconds of chirping, then a longer rest. */
class Bout {
  private singing = false;
  private until: number;
  constructor(private readonly kit: SoundKit, private readonly sing: { min: number; max: number }, private readonly rest: { min: number; max: number }) {
    this.until = kit.now + kit.range(0, rest.max);
  }
  /** True while this voice is in a singing bout. */
  update(): boolean {
    const now = this.kit.now;
    if (now >= this.until) {
      this.singing = !this.singing;
      const span = this.singing ? this.sing : this.rest;
      this.until = now + this.kit.range(span.min, span.max);
    }
    return this.singing;
  }
}

/**
 * Starlake: a windless, still night. No steady noise at all: only now and then a cricket sings for a while, and a
 * frog calls from the reeds.
 */
export function createStarlakeAmbience(kit: SoundKit): Ambience {
  const mix = new Mix(kit, TRIM);
  const pans: AudioNode[] = [];
  const crickets = CRICKETS.map((c) => {
    const out = panned(kit, mix.output, c.pan);
    pans.push(out);
    return {
      bout: new Bout(kit, { min: 4, max: 12 }, { min: 8, max: 25 }),
      chirps: new Scatter(kit, { min: 0.3, max: 0.65 }, (when) => cricket(kit, out, when, { pitch: c.pitch, gain: c.gain })),
    };
  });
  const frogOut = panned(kit, mix.output, -0.2);
  pans.push(frogOut);
  const frogs = new Scatter(kit, { min: 6, max: 18 }, (when) => {
    frog(kit, frogOut, when, { pitch: kit.range(380, 520), gain: 0.04 });
  });

  return {
    output: mix.output,
    update() {
      for (const c of crickets) c.chirps.update(c.bout.update() ? 1 : 0);
      frogs.update();
    },
    dispose() {
      mix.dispose();
      for (const p of pans) p.disconnect();
    },
  };
}
