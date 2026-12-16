import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, panned, sendToReverb } from '../../audio/kit';
import { Mix, Scatter } from '../../audio/layers';
import { AMBIENCE_LOOPS, WILDLIFE_POOLS, canFetchAudioAssets } from '../../audio/manifest';
import { AdaptiveSampleLoop, SamplePool } from '../../audio/samples';
import { cricket, frog } from '../../audio/voices';

/** Three crickets around you, each its own pitch and place. */
const CRICKETS = [
  { pitch: 4300, pan: -0.6, gain: 0.015, rate: 0.96 },
  { pitch: 4800, pan: 0.25, gain: 0.011, rate: 1.0 },
  { pitch: 5400, pan: 0.7, gain: 0.014, rate: 1.05 },
];

const FROG_PANS = [-0.75, -0.38, 0, 0.38, 0.75] as const;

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
 * Starlake: a still summer night filled with delicate, continuous insect chirping in the grass, a few closer
 * crickets singing in gentle bouts, and occasional distant frogs calling from random positions in the reeds.
 */
export function createStarlakeAmbience(kit: SoundKit): Ambience {
  const mix = new Mix(kit, TRIM);
  const nightRev = sendToReverb(kit, mix.output, 0.28);

  // Continuous delicate summer-night insect bed (pure high-passed night insects, no wind or rumble).
  if (canFetchAudioAssets()) {
    mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.starlakeNight, { gain: 0.095, lowpassHz: 9500, fadeSeconds: 1.5 }));
  }

  const cricketPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.crickets) : null;
  const frogPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.frogs) : null;
  void cricketPool?.preload();
  void frogPool?.preload();

  const pans: AudioNode[] = [];
  const crickets = CRICKETS.map((c) => {
    const out = panned(kit, mix.output, c.pan);
    if (out !== mix.output) pans.push(out);
    let nextRealAt = 0;
    return {
      bout: new Bout(kit, { min: 4, max: 11 }, { min: 10, max: 26 }),
      chirps: new Scatter(kit, { min: 0.3, max: 0.65 }, (when) => {
        if (cricketPool && cricketPool.readyCount > 0) {
          if (when >= nextRealAt) {
            cricketPool.play(out, when, { gain: c.gain * 2.4, rate: c.rate, rateJitter: 0.03, gainJitter: 0.15 });
            nextRealAt = when + 2.05;
          }
          return;
        }
        cricket(kit, out, when, { pitch: c.pitch, gain: c.gain });
      }),
    };
  });

  const frogSoft = kit.filter('lowpass', 3600, 0.7);
  frogSoft.connect(mix.output);
  const frogLanes = FROG_PANS.map((pan) => {
    const out = panned(kit, frogSoft, pan);
    if (out !== frogSoft) pans.push(out);
    return out;
  });
  // Occasional distant frog calls (every 10-24 seconds)
  const frogs = new Scatter(kit, { min: 10, max: 24 }, (when) => {
    const lane = frogLanes[Math.floor(kit.rng() * frogLanes.length)];
    if (frogPool?.play(lane, when, { gain: 0.095, rateJitter: 0.08, gainJitter: 0.2 })) return;
    frog(kit, lane, when, { pitch: kit.range(380, 520), gain: 0.035 });
  });

  return {
    output: mix.output,
    update() {
      for (const c of crickets) c.chirps.update(c.bout.update() ? 1 : 0);
      frogs.update();
    },
    dispose() {
      mix.dispose();
      nightRev?.disconnect();
      frogSoft.disconnect();
      for (const p of pans) p.disconnect();
    },
  };
}
