import type * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { crackle, pop, sizzle, tick } from '../../audio/voices';
import type { FrameContext } from '../../core/GameScene';

export interface InteriorSoundState {
  /** 1 (embers) .. 3 (roaring). */
  fireLevel(): number;
  fireplace: THREE.Vector3Like;
  clock: THREE.Vector3Like;
  /** Feet above this are upstairs (study, bedroom). */
  upstairsY: number;
  /** Feet above this are out on the roof terrace. */
  terraceY: number;
}

/** 1 near the source, falling off smoothly with distance (half at `half` metres). */
export function falloff(d: number, half: number): number {
  return 1 / (1 + (d / half) * (d / half));
}

const dist = (a: THREE.Vector3Like, b: THREE.Vector3Like) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Output trim, measured in the browser (see the plan 6a notes). */
const TRIM = 2.2;

/**
 * Castle interior: still air, no wind. Wood burning in the hearth (crackles in little clusters, now and then a pop
 * or a hiss of sap, the soft breath of the flame), busier and a little louder as it is fed, fainter away from it and
 * upstairs; the wall clock's tick-tock. Only out on the roof terrace is there a breeze.
 */
export function createInteriorAmbience(kit: SoundKit, state: InteriorSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const flame = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 650, q: 0.7, gain: 0 }));
  const terraceWind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 420, q: 0.6, gain: 0 }));
  const sfx = kit.gain(1);
  sfx.connect(mix.output);

  let fireNear = 1;
  let clockNear = 1;
  let level = state.fireLevel();
  // A cluster of 1-4 crackles a few tens of milliseconds apart, like a log settling.
  const crackles = new Scatter(kit, { min: 0.15, max: 1.1 }, (when) => {
    const n = 1 + Math.floor(kit.rng() * 4);
    let t = when;
    for (let i = 0; i < n; i++) {
      crackle(kit, sfx, t, { gain: 0.1 * fireNear });
      t += kit.range(0.01, 0.06);
    }
  });
  const pops = new Scatter(kit, { min: 4, max: 12 }, (when) => pop(kit, sfx, when, { gain: 0.12 * fireNear }));
  const sizzles = new Scatter(kit, { min: 10, max: 25 }, (when) => sizzle(kit, sfx, when, { gain: 0.012 * fireNear }));

  // Tick-tock on the whole seconds of the audio clock.
  let nextTick = Math.ceil(kit.now + 0.05);
  let tock = false;

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const p = frame.player;
      const onTerrace = p.y > state.terraceY - 0.5;
      const upstairs = !onTerrace && p.y > state.upstairsY - 0.5;
      const through = onTerrace ? 0.03 : upstairs ? 0.2 : 1;
      level = state.fireLevel();
      fireNear = falloff(dist(p, state.fireplace), 3) * through * (0.7 + 0.15 * level);
      clockNear = falloff(dist(p, state.clock), 2.5) * through;

      // The flame breathes: a soft, quick flutter.
      const flutter = 0.6 + 0.4 * wobble(frame.elapsed * 6, 2);
      flame.set(0.006 * level * fireNear * flutter, 550 + 120 * level, 0.08);
      const gust = wobble(frame.elapsed * 0.25, 7);
      terraceWind.set(onTerrace ? 0.03 + 0.05 * gust : 0, 340 + 160 * gust, 0.5);
      crackles.update(0.6 + 0.5 * (level - 1));
      pops.update(0.7 + 0.3 * (level - 1));
      sizzles.update(1);

      const now = kit.now;
      if (nextTick < now - 1) nextTick = Math.ceil(now);
      while (nextTick < now + 0.2) {
        if (clockNear > 0.01) tick(kit, sfx, Math.max(nextTick, now), { pitch: tock ? 2100 : 2600, gain: 0.05 * clockNear });
        tock = !tock;
        nextTick += 1;
      }
    },
    dispose() {
      mix.dispose();
      sfx.disconnect();
    },
  };
}
