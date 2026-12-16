export const MOVE_HINT_DELAY = 8;
export const MOVE_HINT_TEXT = 'WASD 走走看';
export const SIT_HINT_TEXT = '移动起身';
export const SIT_HINT_DURATION = 4;

export interface OnboardingFrame {
  dt: number;
  playing: boolean;
  moving: boolean;
  sitting: boolean;
  introActive: boolean;
}

/**
 * Progressive, non-intrusive hints (E3):
 * - Never shows a wall of controls upfront.
 * - After MOVE_HINT_DELAY seconds of idle play without moving, softly shows "WASD 走走看" once; fades out as soon as the player walks.
 * - When the player sits down, briefly shows "移动起身" for SIT_HINT_DURATION seconds (only the first couple of times).
 */
export class OnboardingHints {
  private idleSeconds = 0;
  private moveLearned = false;
  private wasSitting = false;
  private sitHintRemaining = 0;
  private sitHintCount = 0;
  private currentText: string | null = null;

  get hint(): string | null {
    return this.currentText;
  }

  update(f: OnboardingFrame): string | null {
    if (!f.playing || f.introActive) {
      this.currentText = null;
      return null;
    }

    if (f.sitting) {
      if (!this.wasSitting) {
        this.wasSitting = true;
        if (this.sitHintCount < 2) {
          this.sitHintCount++;
          this.sitHintRemaining = SIT_HINT_DURATION;
        }
      }
      if (this.sitHintRemaining > 0) {
        this.sitHintRemaining = Math.max(0, this.sitHintRemaining - f.dt);
        this.currentText = this.sitHintRemaining > 0 ? SIT_HINT_TEXT : null;
      } else {
        this.currentText = null;
      }
      return this.currentText;
    }

    this.wasSitting = false;
    this.sitHintRemaining = 0;

    if (f.moving) {
      this.moveLearned = true;
      this.currentText = null;
      return null;
    }

    if (!this.moveLearned) {
      this.idleSeconds += f.dt;
      this.currentText = this.idleSeconds >= MOVE_HINT_DELAY ? MOVE_HINT_TEXT : null;
    } else {
      this.currentText = null;
    }
    return this.currentText;
  }
}
