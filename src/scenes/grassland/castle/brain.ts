import { CASTLE } from '../../../config';

export type CastleMode = 'walking' | 'stopping' | 'kneeling' | 'lowering' | 'docked' | 'raising' | 'rising';
export interface BrainOutput { mode: CastleMode; speed: number; crouch: number; stairs: number }

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Pure stop-kneel-dock state machine. No rendering, no physics. */
export class CastleBrain {
  private mode: CastleMode;
  private speed = 0;
  private crouch = 0;
  private stairs = 0;
  private awayTime = 0;
  /** Reused by update() so the per-frame call allocates nothing. */
  private readonly live: BrainOutput = { mode: 'walking', speed: 0, crouch: 0, stairs: 0 };

  constructor(startDocked = false) {
    if (startDocked) {
      this.mode = 'docked';
      this.crouch = 1;
      this.stairs = 1;
    } else {
      this.mode = 'walking';
    }
  }

  /** A snapshot copy (safe to keep or modify). */
  get output(): BrainOutput {
    return { mode: this.mode, speed: this.speed, crouch: this.crouch, stairs: this.stairs };
  }

  /**
   * Advances the state machine. Returns a live view that the next update() overwrites: read it, don't keep it
   * (use `output` for a snapshot).
   */
  update(dt: number, playerDist: number, feetPlanted: boolean): Readonly<BrainOutput> {
    if (!(dt > 0)) return this.writeLive();
    const near = playerDist < CASTLE.stopRadius;
    const away = playerDist > CASTLE.resumeRadius;

    // Interrupt rules first: the player coming back while the castle is getting up.
    if ((this.mode === 'raising' || this.mode === 'rising') && near) {
      this.mode = this.stairs > 0 ? 'lowering' : 'kneeling';
    }

    switch (this.mode) {
      case 'walking':
        if (near) { this.mode = 'stopping'; this.stepStopping(dt, away, feetPlanted); break; }
        this.speed = Math.min(CASTLE.walkSpeed, this.speed + CASTLE.accel * dt);
        break;
      case 'stopping':
        this.stepStopping(dt, away, feetPlanted);
        break;
      case 'kneeling':
        this.crouch = clamp01(this.crouch + dt / CASTLE.kneelTime);
        if (this.crouch >= 1) this.mode = 'lowering';
        break;
      case 'lowering':
        this.stairs = clamp01(this.stairs + dt / CASTLE.stairsTime);
        if (this.stairs >= 1) { this.mode = 'docked'; this.awayTime = 0; }
        break;
      case 'docked':
        if (away) {
          this.awayTime += dt;
          if (this.awayTime >= CASTLE.resumeDelay) { this.mode = 'raising'; this.awayTime = 0; }
        } else {
          this.awayTime = 0;
        }
        break;
      case 'raising':
        this.stairs = clamp01(this.stairs - dt / CASTLE.stairsTime);
        if (this.stairs <= 0) this.mode = 'rising';
        break;
      case 'rising':
        this.crouch = clamp01(this.crouch - dt / CASTLE.kneelTime);
        if (this.crouch <= 0) this.mode = 'walking';
        break;
    }
    return this.writeLive();
  }

  private writeLive(): Readonly<BrainOutput> {
    const o = this.live;
    o.mode = this.mode; o.speed = this.speed; o.crouch = this.crouch; o.stairs = this.stairs;
    return o;
  }

  private stepStopping(dt: number, away: boolean, feetPlanted: boolean): void {
    this.speed = Math.max(0, this.speed - CASTLE.accel * dt);
    if (away) { this.mode = 'walking'; return; }
    if (this.speed === 0 && feetPlanted) this.mode = 'kneeling';
  }
}
