import type { FrameContext } from '../core/GameScene';
import type { AudioEngine } from './AudioEngine';
import { createKit, type SoundKit } from './kit';
import { rampTo } from './ramp';
import type { SpacePreset } from './reverb';

function defaultSpaceForScene(sceneId: string): SpacePreset {
  return sceneId === 'interior' ? 'hall' : 'outdoor';
}

/** A scene's background sound: built from the kit, driven by the scene's state every frame. */
export interface Ambience {
  readonly output: AudioNode;
  /** Called every frame while this is the current scene's ambience (never for a remote, through-the-portal frame). */
  update(frame: FrameContext): void;
  dispose(): void;
}

/** What the director needs from a scene. */
export interface AmbienceSource {
  readonly id: string;
  createAmbience?(kit: SoundKit): Ambience | null;
}

interface Voice {
  scene: AmbienceSource;
  ambience: Ambience | null;
  gain: GainNode | null;
  /** Audio-clock time this voice has faded out by (then it is disposed); null while it is current. */
  endAt: number | null;
}

/**
 * Plays the current scene's ambience into the ambience bus and fades between scenes: leave() fades out with the
 * paper fade, enter() fades in, crossfade() is enter() for walking through a portal. Before audio is unlocked it
 * only remembers the scene and starts it on the first update() after unlock.
 */
export class AmbienceDirector {
  private target: AmbienceSource | null = null;
  private targetFade = 0;
  private current: Voice | null = null;
  private readonly fading: Voice[] = [];
  private kit: SoundKit | null = null;

  constructor(private readonly engine: AudioEngine) {}

  /** The scene whose ambience is playing (or about to). */
  get currentId(): string | null { return this.current?.scene.id ?? this.target?.id ?? null; }

  /** Voices still fading out. */
  get fadingCount(): number { return this.fading.length; }

  enter(scene: AmbienceSource, fadeSeconds: number): void {
    if (this.current && this.current.scene === scene) return;
    if (this.current) this.fadeOut(this.current, fadeSeconds);
    this.current = null;
    this.target = scene;
    this.targetFade = fadeSeconds;
    this.startIfReady();
  }

  /** Fades walking through a doorway: the old world out while the new one comes in. */
  crossfade(scene: AmbienceSource, seconds: number): void {
    this.enter(scene, seconds);
  }

  /** Fades the current ambience out (a paper fade to another scene has begun). */
  leave(fadeSeconds: number): void {
    if (this.current) this.fadeOut(this.current, fadeSeconds);
    this.current = null;
    this.target = null;
  }

  update(frame: FrameContext): void {
    if (!this.current) this.startIfReady();
    this.current?.ambience?.update(frame);
    const ctx = this.engine.ctx;
    if (!ctx) return;
    for (let i = this.fading.length - 1; i >= 0; i--) {
      const v = this.fading[i];
      if (v.endAt !== null && ctx.currentTime >= v.endAt) {
        this.fading.splice(i, 1);
        this.release(v);
      }
    }
  }

  dispose(): void {
    if (this.current) this.release(this.current);
    for (const v of this.fading) this.release(v);
    this.current = null;
    this.fading.length = 0;
    this.target = null;
  }

  private startIfReady(): void {
    const ctx = this.engine.ctx;
    const bus = this.engine.bus('ambience');
    const scene = this.target;
    if (!ctx || !bus || !scene) return;
    this.target = null;
    this.kit ??= createKit(ctx, Math.random, {
      reverb: this.engine.reverbInput(),
      setSpace: (space, fade) => this.engine.setSpace(space, fade),
    });
    this.engine.setSpace(defaultSpaceForScene(scene.id), Math.max(0.25, this.targetFade));
    let ambience: Ambience | null = null;
    try {
      ambience = scene.createAmbience?.(this.kit) ?? null;
    } catch (err) {
      console.warn(`${scene.id}: ambience failed to start`, err);
    }
    let gain: GainNode | null = null;
    if (ambience) {
      gain = ctx.createGain();
      gain.gain.value = 0;
      ambience.output.connect(gain);
      gain.connect(bus);
      rampTo(gain.gain, 1, this.targetFade, ctx.currentTime);
    }
    this.current = { scene, ambience, gain, endAt: null };
  }

  private fadeOut(v: Voice, seconds: number): void {
    const ctx = this.engine.ctx;
    if (!ctx || !v.gain) {
      this.release(v);
      return;
    }
    rampTo(v.gain.gain, 0, seconds, ctx.currentTime);
    v.endAt = ctx.currentTime + seconds + 0.05;
    this.fading.push(v);
  }

  private release(v: Voice): void {
    try { v.ambience?.dispose(); } catch (err) { console.warn(`${v.scene.id}: ambience dispose failed`, err); }
    v.gain?.disconnect();
    v.ambience = null;
    v.gain = null;
  }
}
