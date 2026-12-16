import type { Interactable } from '../interact/Interactable';
import type { AudioEngine } from './AudioEngine';
import { createKit, panned, sendToReverb, type SoundKit } from './kit';
import { SCENE_AUDIO_MANIFEST, SFX_SAMPLES, STEP_SAMPLES, canFetchAudioAssets } from './manifest';
import { SamplePool, getAssetCache } from './samples';
import { PROMPT_SOUNDS, SFX, type SfxName, type Surface, footstep } from './sfxLibrary';

/** Dry SFX reverb send levels: gentle room glue for foley, richer air for bells and chimes. */
const DEFAULT_REVERB_SEND = 0.24;
const RINGING_REVERB_SEND = 0.52;
const RINGING_SFX = new Set<SfxName>(['bell', 'bigBell', 'shopBell', 'windchime', 'pot', 'lid', 'stars']);
const STEREO_LANES = [-0.14, -0.07, 0, 0.07, 0.14] as const;

/** Per-SFX gain trims for normalised CC0 recordings (keeps every sound gentle and balanced above ambience). */
const SFX_SAMPLE_GAIN: Partial<Record<SfxName, number>> = {
  bigBell: 0.34,
  bell: 0.28,
  windchime: 0.24,
  shopBell: 0.24,
  door: 0.22,
  doorClose: 0.26,
  switch: 0.24,
  page: 0.22,
  paper: 0.22,
  curtain: 0.24,
  pillow: 0.22,
  puff: 0.22,
  throw: 0.2,
  skip: 0.22,
};

/** Gentle per-surface footstep gains for normalised CC0 recordings. */
const STEP_SURFACE_GAIN: Record<Surface, number> = {
  grass: 0.14,
  wood: 0.12,
  stone: 0.1,
  gravel: 0.11,
  puddle: 0.12,
  earth: 0.13,
  snow: 0.15,
};

/** Plays interaction sounds and footsteps into the sfx bus (CC0 sample pools with automatic synthesis fallback). */
export class Sfx {
  private kit: SoundKit | null = null;
  private dryBus: GainNode | null = null;
  private ringBus: GainNode | null = null;
  private dryLanes: AudioNode[] = [];
  private ringLanes: AudioNode[] = [];
  private stepFoot = 0;
  private readonly sfxUrls = new Map<SfxName, readonly string[]>();
  private readonly stepUrls = new Map<Surface, readonly string[]>();
  private readonly sfxPools = new Map<SfxName, SamplePool>();
  private readonly stepPools = new Map<Surface, SamplePool>();
  private readonly preloadedScenes = new Set<string>();

  constructor(private readonly engine: AudioEngine) {
    if (canFetchAudioAssets()) {
      for (const [name, urls] of Object.entries(SFX_SAMPLES) as Array<[SfxName, readonly string[] | undefined]>) {
        if (urls && urls.length > 0) this.sfxUrls.set(name, urls);
      }
      for (const [surface, urls] of Object.entries(STEP_SAMPLES) as Array<[Surface, readonly string[]]>) {
        if (urls.length > 0) this.stepUrls.set(surface, urls);
      }
    }
  }

  /** Registers CC0 sample URLs for an interaction SFX (falls back to synthesis until loaded). */
  registerSfxSamples(name: SfxName, urls: readonly string[]): void {
    this.sfxUrls.set(name, urls);
    this.sfxPools.delete(name);
  }

  /** Registers CC0 sample URLs for a footstep surface (falls back to synthesis until loaded). */
  registerFootstepSamples(surface: Surface, urls: readonly string[]): void {
    this.stepUrls.set(surface, urls);
    this.stepPools.delete(surface);
  }

  /** Preloads registered sample URLs once audio is unlocked (safe no-op before unlock). */
  preload(urls: readonly string[]): void {
    const ctx = this.engine.ctx;
    if (!ctx || urls.length === 0) return;
    void getAssetCache(ctx).preload(urls);
  }

  /** Lazily preloads the ambience, wildlife, footsteps and interactions belonging to `sceneId`. */
  preloadScene(sceneId: string): void {
    if (!canFetchAudioAssets()) return;
    const out = this.out();
    if (!out || !this.kit) return;
    // All 7 footstep surfaces total ~95 KB; warm them all once on first scene so no surface ever falls back.
    if (this.preloadedScenes.size === 0) {
      for (const surface of this.stepUrls.keys()) void this.getStepPool(surface)?.preload();
    }
    if (this.preloadedScenes.has(sceneId)) return;
    const urls = SCENE_AUDIO_MANIFEST[sceneId];
    if (!urls || urls.length === 0) return;
    this.preloadedScenes.add(sceneId);
    const urlSet = new Set(urls);
    this.preload(urls);
    for (const [name, sUrls] of this.sfxUrls) {
      if (sUrls.some((u) => urlSet.has(u))) void this.getSfxPool(name)?.preload();
    }
  }

  play(name: SfxName): void {
    const out = this.out();
    if (!out || !this.kit) return;
    const lanes = RINGING_SFX.has(name) ? this.ringLanes : this.dryLanes;
    const target = lanes[Math.floor(this.kit.rng() * lanes.length)] ?? out;
    const pool = this.getSfxPool(name);
    const gain = SFX_SAMPLE_GAIN[name] ?? 0.26;
    if (pool && pool.play(target, this.kit.now, { gain, rateJitter: 0.035, gainJitter: 0.08 })) return;
    SFX[name](this.kit, target, this.kit.now);
  }

  /** The sound for using `item` while it showed `prompt`: its own `sound`, else the prompt table. */
  interaction(item: Interactable, prompt: string | null): void {
    const name = item.sound !== undefined ? item.sound : prompt !== null ? PROMPT_SOUNDS[prompt] : null;
    if (name) this.play(name);
  }

  step(surface: Surface, weight = 1): void {
    const out = this.out();
    if (!out || !this.kit) return;
    // Alternate subtle left/right foot lanes (indices 1 and 3 => ±0.07) so footsteps feel natural without swaying.
    this.stepFoot = 1 - this.stepFoot;
    const laneIdx = this.stepFoot === 0 ? 1 : 3;
    const target = this.dryLanes[laneIdx] ?? out;
    const pool = this.getStepPool(surface);
    const baseGain = STEP_SURFACE_GAIN[surface] ?? 0.095;
    const gain = Math.min(0.28, baseGain * weight);
    if (pool && pool.play(target, this.kit.now, { gain, rateJitter: 0.045, gainJitter: 0.1 })) return;
    footstep(this.kit, target, this.kit.now, surface, weight);
  }

  private getSfxPool(name: SfxName): SamplePool | null {
    if (!this.kit) return null;
    const existing = this.sfxPools.get(name);
    if (existing) return existing;
    const urls = this.sfxUrls.get(name);
    if (!urls || urls.length === 0) return null;
    const pool = new SamplePool(this.kit, urls);
    this.sfxPools.set(name, pool);
    return pool;
  }

  private getStepPool(surface: Surface): SamplePool | null {
    if (!this.kit) return null;
    const existing = this.stepPools.get(surface);
    if (existing) return existing;
    const urls = this.stepUrls.get(surface);
    if (!urls || urls.length === 0) return null;
    const pool = new SamplePool(this.kit, urls);
    this.stepPools.set(surface, pool);
    return pool;
  }

  private out(): GainNode | null {
    const ctx = this.engine.ctx;
    const bus = this.engine.bus('sfx');
    if (!ctx || !bus) return null;
    if (!this.kit) {
      this.kit = createKit(ctx, Math.random, {
        reverb: this.engine.reverbInput(),
        setSpace: (space, fade) => this.engine.setSpace(space, fade),
      });
      this.dryBus = this.kit.gain(1);
      this.dryBus.connect(bus);
      sendToReverb(this.kit, this.dryBus, DEFAULT_REVERB_SEND);
      this.dryLanes = STEREO_LANES.map((pan) => panned(this.kit!, this.dryBus!, pan));

      this.ringBus = this.kit.gain(1);
      this.ringBus.connect(bus);
      sendToReverb(this.kit, this.ringBus, RINGING_REVERB_SEND);
      this.ringLanes = STEREO_LANES.map((pan) => panned(this.kit!, this.ringBus!, pan));
    }
    return this.dryBus;
  }
}
