import type { Interactable } from '../interact/Interactable';
import type { AudioEngine } from './AudioEngine';
import { createKit, type SoundKit } from './kit';
import { PROMPT_SOUNDS, SFX, type SfxName, type Surface, footstep } from './sfxLibrary';

/** Plays interaction sounds and footsteps into the sfx bus. Silent until audio is unlocked. */
export class Sfx {
  private kit: SoundKit | null = null;

  constructor(private readonly engine: AudioEngine) {}

  play(name: SfxName): void {
    const out = this.out();
    if (!out || !this.kit) return;
    SFX[name](this.kit, out, this.kit.now);
  }

  /** The sound for using `item` while it showed `prompt`: its own `sound`, else the prompt table. */
  interaction(item: Interactable, prompt: string | null): void {
    const name = item.sound !== undefined ? item.sound : prompt !== null ? PROMPT_SOUNDS[prompt] : null;
    if (name) this.play(name);
  }

  step(surface: Surface, weight = 1): void {
    const out = this.out();
    if (!out || !this.kit) return;
    footstep(this.kit, out, this.kit.now, surface, weight);
  }

  private out(): AudioNode | null {
    const ctx = this.engine.ctx;
    const bus = this.engine.bus('sfx');
    if (!ctx || !bus) return null;
    this.kit ??= createKit(ctx);
    return bus;
  }
}
