import type { SfxName } from './sfxLibrary';

/**
 * Lets scene code ask for a sound at the moment something happens (a stone landing in the water) without knowing
 * about the audio engine. main.ts installs the listener; with none installed a cue does nothing.
 */
let listener: ((name: SfxName) => void) | null = null;

export function setCueListener(l: ((name: SfxName) => void) | null): void {
  listener = l;
}

export function cue(name: SfxName): void {
  listener?.(name);
}
