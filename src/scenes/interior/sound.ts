import type * as THREE from 'three';
import type { Ambience } from '../../audio/AmbienceDirector';
import { type SoundKit, distanceCutoff, sendToReverb, spatialPan, stereoPanner, wobble } from '../../audio/kit';
import { Mix, NoiseBed, Scatter } from '../../audio/layers';
import { AMBIENCE_LOOPS, WILDLIFE_POOLS, canFetchAudioAssets } from '../../audio/manifest';
import { glide } from '../../audio/ramp';
import type { SpacePreset } from '../../audio/reverb';
import { AdaptiveSampleLoop, SamplePool } from '../../audio/samples';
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
 * Castle interior: still air, no wind. Real crackling wood fire in the hearth (spatially panned and muffled upstairs),
 * real mechanical wall clock tick-tock, and a soft breeze only out on the roof terrace.
 */
export function createInteriorAmbience(kit: SoundKit, state: InteriorSoundState): Ambience {
  const mix = new Mix(kit, TRIM);
  const flame = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 650, q: 0.7, gain: 0 }));
  const terraceWind = mix.add(new NoiseBed(kit, { color: 'pink', type: 'bandpass', frequency: 420, q: 0.6, gain: 0 }));

  const fireFilter = kit.filter('lowpass', 12000, 0.7);
  const firePan = stereoPanner(kit, mix.output, 0);
  fireFilter.connect(firePan ?? mix.output);
  const fireRev = sendToReverb(kit, firePan ?? fireFilter, 0.24);

  const clockFilter = kit.filter('lowpass', 12000, 0.7);
  const clockPan = stereoPanner(kit, mix.output, 0);
  clockFilter.connect(clockPan ?? mix.output);
  const clockRev = sendToReverb(kit, clockPan ?? clockFilter, 0.2);

  // Real CC0 hearth fire routed directly into the spatialised fireFilter -> firePan -> mix + reverb!
  const realFire = canFetchAudioAssets()
    ? new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.fireplace, { gain: 0, lowpassHz: 9500, fadeSeconds: 1.0 })
    : null;
  if (realFire) realFire.output.connect(fireFilter);

  const realTerraceWind = canFetchAudioAssets()
    ? mix.add(new AdaptiveSampleLoop(kit, AMBIENCE_LOOPS.terraceWind, { gain: 0, lowpassHz: 4200, fadeSeconds: 1.0 }))
    : null;

  const tickPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.clockTick) : null;
  const tockPool = canFetchAudioAssets() ? new SamplePool(kit, WILDLIFE_POOLS.clockTock) : null;
  void tickPool?.preload();
  void tockPool?.preload();

  let fireNear = 1;
  let clockNear = 1;
  let level = state.fireLevel();
  let lastSpace: SpacePreset | null = null;
  let fireRealMix = 0;
  let windRealMix = 0;

  // Fallback synthetic hearth pops while the real CC0 fireplace recording is still loading.
  const crackles = new Scatter(kit, { min: 0.15, max: 1.1 }, (when) => {
    if (fireRealMix > 0.8) return;
    const n = 1 + Math.floor(kit.rng() * 4);
    let t = when;
    for (let i = 0; i < n; i++) {
      crackle(kit, fireFilter, t, { gain: 0.1 * fireNear * (1 - fireRealMix) });
      t += kit.range(0.01, 0.06);
    }
  });
  const pops = new Scatter(kit, { min: 4, max: 12 }, (when) => {
    if (fireRealMix > 0.8) return;
    pop(kit, fireFilter, when, { gain: 0.12 * fireNear * (1 - fireRealMix) });
  });
  const sizzles = new Scatter(kit, { min: 10, max: 25 }, (when) => {
    if (fireRealMix > 0.8) return;
    sizzle(kit, fireFilter, when, { gain: 0.012 * fireNear * (1 - fireRealMix) });
  });

  // Tick-tock on the whole seconds of the audio clock.
  let nextTick = Math.ceil(kit.now + 0.05);
  let tock = false;

  return {
    output: mix.output,
    update(frame: FrameContext) {
      const p = frame.player;
      const now = kit.now;
      const onTerrace = p.y > state.terraceY - 0.5;
      const upstairs = !onTerrace && p.y > state.upstairsY - 0.5;
      const through = onTerrace ? 0.03 : upstairs ? 0.2 : 1;
      const floorCapHz = onTerrace ? 320 : upstairs ? 580 : 14000;

      const space: SpacePreset = onTerrace ? 'outdoor' : upstairs ? 'room' : 'hall';
      if (space !== lastSpace) {
        lastSpace = space;
        kit.setSpace?.(space, 0.6);
      }

      if (realFire?.loaded) fireRealMix = Math.min(1, fireRealMix + frame.dt);
      if (realTerraceWind?.loaded) windRealMix = Math.min(1, windRealMix + frame.dt);

      level = state.fireLevel();
      const fireDist = dist(p, state.fireplace);
      const clockDist = dist(p, state.clock);
      fireNear = falloff(fireDist, 3) * through * (0.7 + 0.15 * level);
      clockNear = falloff(clockDist, 2.5) * through;

      glide(fireFilter.frequency, Math.min(floorCapHz, distanceCutoff(fireDist, 12000, 1800, 6)), now, 0.2);
      glide(clockFilter.frequency, Math.min(floorCapHz, distanceCutoff(clockDist, 12000, 1600, 5)), now, 0.2);
      if (firePan) glide(firePan.pan, spatialPan(p, frame.camera, state.fireplace), now, 0.12);
      if (clockPan) glide(clockPan.pan, spatialPan(p, frame.camera, state.clock), now, 0.12);

      const flutter = 0.6 + 0.4 * wobble(frame.elapsed * 6, 2);
      const flameHz = onTerrace ? 220 : upstairs ? 280 : 550 + 120 * level;
      flame.set(0.006 * level * fireNear * flutter * (1 - fireRealMix), flameHz, 0.08);
      realFire?.set(0.16 * fireNear * (0.75 + 0.2 * level) * fireRealMix, 1400 + 450 * level, 0.2);

      const gust = wobble(frame.elapsed * 0.25, 7);
      terraceWind.set((onTerrace ? 0.03 + 0.05 * gust : 0) * (1 - windRealMix), 340 + 160 * gust, 0.5);
      realTerraceWind?.set((onTerrace ? 0.11 + 0.12 * gust : 0) * windRealMix, 1800 + 2200 * gust, 0.5);

      crackles.update(0.6 + 0.5 * (level - 1));
      pops.update(0.7 + 0.3 * (level - 1));
      sizzles.update(1);

      if (nextTick < now - 1) nextTick = Math.ceil(now);
      while (nextTick < now + 0.2) {
        if (clockNear > 0.01) {
          const when = Math.max(nextTick, now);
          const pool = tock ? tockPool : tickPool;
          if (!pool?.play(clockFilter, when, { gain: 0.14 * clockNear, rateJitter: 0.015, gainJitter: 0.05 })) {
            tick(kit, clockFilter, when, { pitch: tock ? 2100 : 2600, gain: 0.05 * clockNear });
          }
        }
        tock = !tock;
        nextTick += 1;
      }
    },
    dispose() {
      realFire?.dispose();
      mix.dispose();
      fireFilter.disconnect();
      firePan?.disconnect();
      fireRev?.disconnect();
      clockFilter.disconnect();
      clockPan?.disconnect();
      clockRev?.disconnect();
    },
  };
}
