import { LOAD_FAILED_TEXT } from '../core/SceneManager';

export const LOADING_TEXT = '正在展开草原…';
export const LOADING_Z = '1500';
const PAUSE_TEXT = '点击继续 · WASD 移动 · Shift 奔跑 · 空格 跳跃 · Esc 暂停';

export class Hud {
  private readonly pause: HTMLDivElement;
  private readonly loading: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private paused = false;
  private crosshairEnabled = true;

  constructor(root: HTMLElement) {
    const layer = (zIndex: string, bg: string) => {
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
        pointerEvents: 'none', zIndex, background: bg, color: '#fff',
        font: '18px sans-serif', textShadow: '0 1px 4px #000',
      });
      root.appendChild(el);
      return el;
    };
    this.pause = layer('500', 'rgba(0,0,0,0.45)');
    this.pause.textContent = PAUSE_TEXT;
    // Above the fader (z 1000) so the text stays readable while the fader is opaque during the boot load.
    this.loading = layer(LOADING_Z, 'rgba(0,0,0,0.6)');
    this.crosshair = document.createElement('div');
    Object.assign(this.crosshair.style, {
      position: 'fixed', left: '50%', top: '50%', width: '6px', height: '6px', marginLeft: '-3px', marginTop: '-3px',
      borderRadius: '50%', background: 'rgba(255,255,255,0.85)', boxShadow: '0 0 0 1px rgba(0,0,0,0.5)',
      pointerEvents: 'none', zIndex: '400',
    });
    root.appendChild(this.crosshair);
    this.updateCrosshair();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pause.style.display = paused ? 'flex' : 'none';
    this.updateCrosshair();
  }

  /** The crosshair is shown only while playing; still mode (no player) turns it off for good. */
  setCrosshairEnabled(enabled: boolean): void {
    this.crosshairEnabled = enabled;
    this.updateCrosshair();
  }

  private updateCrosshair(): void {
    this.crosshair.style.display = this.crosshairEnabled && !this.paused ? 'block' : 'none';
  }

  setLoading(text: string | null): void {
    this.loading.textContent = text ?? '';
    this.loading.style.display = text === null ? 'none' : 'flex';
  }
}

/**
 * Runs the whole boot behind the loading overlay. On success the overlay hides; on failure it
 * stays visible with the failure text and the cause is logged (never rethrown).
 */
export async function bootWithOverlay(hud: Hud, boot: () => Promise<void>): Promise<void> {
  hud.setLoading(LOADING_TEXT);
  try {
    await boot();
    hud.setLoading(null);
  } catch (err) {
    console.error(err);
    hud.setLoading(LOAD_FAILED_TEXT);
  }
}
