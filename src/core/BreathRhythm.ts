/** Slow calming breathing period (~6 breaths/min, 10 s per cycle). */
export const BREATH_PERIOD = 10;
/** Fraction of the cycle spent gently inhaling (4.5 s inhale, 5.5 s exhale). */
const INHALE_FRACTION = 0.45;
const FADE_IN_SECONDS = 6;
const HOLD_SECONDS = 90;
const FADE_OUT_SECONDS = 20;
const STAND_FADE_SECONDS = 3;

export interface BreathState {
  /** 0 when inactive, smoothly fades up to 1 while seated, then gently returns to 0 after ~2 min. */
  active: number;
  /** Cycle progress in [0, 1). */
  phase: number;
  /** Smooth 0..1 inhale/exhale wave (0 = trough, 1 = peak). */
  value: number;
}

/** Asymmetric cosine breath wave in [0, 1]: 4.5 s smooth inhale, 5.5 s smooth exhale. */
export function breathWave(phase: number): number {
  const p = ((phase % 1) + 1) % 1;
  if (p < INHALE_FRACTION) {
    const u = p / INHALE_FRACTION;
    return 0.5 - 0.5 * Math.cos(u * Math.PI);
  }
  const u = (p - INHALE_FRACTION) / (1 - INHALE_FRACTION);
  return 0.5 + 0.5 * Math.cos(u * Math.PI);
}

/** Latest frame's breathing state, readable by rooms & props without changing RoomBuild.update's signature. */
export const currentBreath: BreathState = { active: 0, phase: 0, value: 0 };

/**
 * World breathing rhythm (H1): while the player sits quietly, subtly guides one periodic natural
 * element in the scene toward a 10-second breathing cadence, then naturally dissolves back after
 * 1.5-2 minutes — no UI, no text, no numbers.
 */
export class BreathRhythm {
  private active = 0;
  private phase = 0;
  private sitElapsed = 0;
  private wasSitting = false;
  private readonly snapshot: BreathState = { active: 0, phase: 0, value: 0 };

  update(dt: number, sitting: boolean): BreathState {
    if (sitting) {
      if (!this.wasSitting) {
        this.wasSitting = true;
        this.sitElapsed = 0;
        // Start from a calm exhale trough so the first swell feels like taking a breath in.
        this.phase = 0;
      }
      this.sitElapsed += dt;
      if (this.sitElapsed < FADE_IN_SECONDS) {
        this.active = Math.min(1, this.active + dt / FADE_IN_SECONDS);
      } else if (this.sitElapsed < FADE_IN_SECONDS + HOLD_SECONDS) {
        this.active = 1;
      } else {
        const outT = (this.sitElapsed - (FADE_IN_SECONDS + HOLD_SECONDS)) / FADE_OUT_SECONDS;
        this.active = Math.max(0, 1 - outT);
      }
    } else {
      this.wasSitting = false;
      this.sitElapsed = 0;
      if (this.active > 0) {
        this.active = Math.max(0, this.active - dt / STAND_FADE_SECONDS);
      }
    }

    this.phase = (this.phase + dt / BREATH_PERIOD) % 1;
    this.snapshot.active = this.active;
    this.snapshot.phase = this.phase;
    this.snapshot.value = breathWave(this.phase);
    currentBreath.active = this.snapshot.active;
    currentBreath.phase = this.snapshot.phase;
    currentBreath.value = this.snapshot.value;
    return this.snapshot;
  }

  reset(): void {
    this.active = 0;
    this.phase = 0;
    this.sitElapsed = 0;
    this.wasSitting = false;
    this.snapshot.active = 0;
    this.snapshot.phase = 0;
    this.snapshot.value = 0;
    currentBreath.active = 0;
    currentBreath.phase = 0;
    currentBreath.value = 0;
  }
}
