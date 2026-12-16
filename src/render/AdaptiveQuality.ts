import { PORTAL } from '../config';

export interface QualityTier {
  readonly tier: number;
  readonly pixelRatioScale: number;
  readonly portalRtScale: number;
}

export const QUALITY_TIERS: readonly QualityTier[] = [
  { tier: 0, pixelRatioScale: 1.0, portalRtScale: PORTAL.rtScale },
  { tier: 1, pixelRatioScale: 0.82, portalRtScale: 0.6 },
  { tier: 2, pixelRatioScale: 0.65, portalRtScale: 0.45 },
];

/** Step down if smoothed frame time stays above 25 ms (~40 FPS) for 2.5 s. */
const DOWN_MS = 25;
const DOWN_HOLD_SECONDS = 2.5;
/** Step back up if smoothed frame time stays below 15.5 ms (~64 FPS) for 5 s. */
const UP_MS = 15.5;
const UP_HOLD_SECONDS = 5.0;

/**
 * Adaptive quality guard (C4): quietly trims pixel ratio and portal render scale when frame times
 * climb on integrated GPUs, and steps smoothly back up once the frame rate settles.
 */
export class AdaptiveQuality {
  private tierIndex = 0;
  private emaMs = 16.6;
  private badSeconds = 0;
  private goodSeconds = 0;

  get current(): QualityTier {
    return QUALITY_TIERS[this.tierIndex];
  }

  get smoothedMs(): number {
    return this.emaMs;
  }

  /** Call once per rendered frame with raw frame delta `dt` (seconds). */
  update(dt: number): { changed: boolean; quality: QualityTier } {
    if (dt <= 0 || dt > 0.5) return { changed: false, quality: this.current };
    const ms = dt * 1000;
    this.emaMs = this.emaMs * 0.92 + ms * 0.08;

    let changed = false;
    if (this.emaMs > DOWN_MS && this.tierIndex < QUALITY_TIERS.length - 1) {
      this.badSeconds += dt;
      this.goodSeconds = 0;
      if (this.badSeconds >= DOWN_HOLD_SECONDS) {
        this.tierIndex++;
        this.badSeconds = 0;
        changed = true;
      }
    } else if (this.emaMs < UP_MS && this.tierIndex > 0) {
      this.goodSeconds += dt;
      this.badSeconds = 0;
      if (this.goodSeconds >= UP_HOLD_SECONDS) {
        this.tierIndex--;
        this.goodSeconds = 0;
        changed = true;
      }
    } else {
      this.badSeconds = Math.max(0, this.badSeconds - dt * 0.5);
      this.goodSeconds = Math.max(0, this.goodSeconds - dt * 0.5);
    }
    return { changed, quality: this.current };
  }
}
