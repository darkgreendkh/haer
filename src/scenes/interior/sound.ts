import type * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { crackle, tick } from '../../audio/voices';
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

/**
 * Castle interior: a low room tone; the fire's rumble, hiss and crackle, busier and louder as it is fed and fainter
 * away from the hearth; the wall clock's tick-tock; muffled upstairs; wind instead out on the terrace.
 */

/** Output trim, measured in the browser so this scene sits near -30 dBFS RMS at the default volume. */
const TRIM = 4.5;

export function createInteriorAmbience(kit: SoundKit, state: InteriorSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const room = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 220, gain: 0.05 }));
  const rumble = mix.add(new NoiseBed(kit, { color: 'brown', type: 'lowpass', frequency: 320, gain: 0 }));
  const hiss = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 1800, q: 0.5, gain: 0 }));
  const terraceWind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 480, q: 0.6, gain: 0 }));
  const sfx = kit.gain(1);
  sfx.connect(mix.output);

  let fireNear = 1;
  let clockNear = 1;
  let level = state.fireLevel();
  const crackles = new Scatter(kit, { min: 0.08, max: 0.7 }, (when) => crackle(kit, sfx, when, { gain: 0.14 * fireNear }));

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
      fireNear = falloff(dist(p, state.fireplace), 3) * through;
      clockNear = falloff(dist(p, state.clock), 2.5) * through;

      room.set(onTerrace ? 0.01 : upstairs ? 0.04 : 0.05);
      rumble.set(0.05 * level * fireNear, 260 + 60 * level, 0.3);
      hiss.set(0.008 * level * fireNear, undefined, 0.3);
      const gust = wobble(frame.elapsed * 0.25, 7);
      terraceWind.set(onTerrace ? 0.08 + 0.14 * gust : 0, 380 + 260 * gust, 0.5);
      crackles.update(0.5 + 0.6 * (level - 1));

      const now = kit.now;
      if (nextTick < now - 1) nextTick = Math.ceil(now);
      while (nextTick < now + 0.2) {
        if (clockNear > 0.01) tick(kit, sfx, Math.max(nextTick, now), { pitch: tock ? 2100 : 2600, gain: 0.06 * clockNear });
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
