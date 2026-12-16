import type * as THREE from 'three';

/** Duration of the gentle first-entry gaze lift (seconds). */
export const INTRO_DURATION = 2.4;
/** Starting downward pitch offset (rad) so the eye takes in foreground grass and wildflowers before lifting to the castle. */
const START_PITCH = -0.22;
/** Subtle settling pitch (rad) looking slightly up at the walking castle and sky. */
const END_PITCH = 0.04;
/** Gentle forward drift (metres) along initial facing during the opening glide. */
const START_BACK_OFFSET = 0.7;
/**
 * Seconds a hurried glide takes to settle. Cutting the glide dead on the first key press would jump the eye
 * up to 0.7 m forward in one frame; instead it eases the rest of the way in about a third of a second.
 */
export const INTRO_HURRY_SECONDS = 0.35;

function easeOutCubic(t: number): number {
  const u = 1 - Math.min(1, Math.max(0, t));
  return 1 - u * u * u;
}

/**
 * First-entry opening glide (E2): when the player first clicks into the grassland, the gaze lifts softly from
 * the meadow wildflowers up toward the walking castle. Any walk input or mouse motion skips it immediately.
 */
export class IntroCamera {
  private elapsed = 0;
  private _active = false;
  private basePos = { x: 0, y: 0, z: 0 };
  private baseYaw = 0;
  private hurryRate = 0;

  get active(): boolean {
    return this._active;
  }

  /** Arms the intro glide from the player's current eye position and yaw. */
  start(eye: { x: number; y: number; z: number }, yaw: number): void {
    this.basePos = { x: eye.x, y: eye.y, z: eye.z };
    this.baseYaw = yaw;
    this.elapsed = 0;
    this.hurryRate = 0;
    this._active = true;
  }

  /** Cancels the glide early (e.g. player moved, looked, paused, or changed scene). */
  skip(): void {
    this._active = false;
  }

  /**
   * Advances the glide and writes the camera pose. Returns true while active, false once finished (the caller
   * hands pitch/yaw back to the player controller cleanly). `skipRequested` ends it at once (e.g. paused, nobody
   * is watching); `hurry` (the player moved or looked) eases the remainder out in INTRO_HURRY_SECONDS.
   */
  update(
    dt: number,
    camera: THREE.PerspectiveCamera,
    opts?: { skipRequested?: boolean; hurry?: boolean },
  ): { active: boolean; pitch: number } {
    if (!this._active) return { active: false, pitch: END_PITCH };
    if (opts?.skipRequested) {
      this._active = false;
      const u = easeOutCubic(this.elapsed / INTRO_DURATION);
      return { active: false, pitch: START_PITCH + (END_PITCH - START_PITCH) * u };
    }
    if (opts?.hurry && this.hurryRate === 0) {
      this.hurryRate = Math.max(1, (INTRO_DURATION - this.elapsed) / INTRO_HURRY_SECONDS);
    }

    this.elapsed = Math.min(INTRO_DURATION, this.elapsed + dt * Math.max(1, this.hurryRate));
    const u = easeOutCubic(this.elapsed / INTRO_DURATION);
    const pitch = START_PITCH + (END_PITCH - START_PITCH) * u;
    const back = START_BACK_OFFSET * (1 - u);

    // yaw 0 faces -Z, so backing up moves along (+sin(yaw), +cos(yaw)).
    camera.position.set(
      this.basePos.x + Math.sin(this.baseYaw) * back,
      this.basePos.y - 0.12 * (1 - u),
      this.basePos.z + Math.cos(this.baseYaw) * back,
    );
    camera.rotation.set(pitch, this.baseYaw, 0, 'YXZ');

    if (this.elapsed >= INTRO_DURATION) {
      this._active = false;
      return { active: false, pitch: END_PITCH };
    }
    return { active: true, pitch };
  }
}
