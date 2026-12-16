import { LOAD_FAILED_TEXT } from '../core/SceneManager';

export const LOADING_TEXT = '正在展开草原…';
export const LOADING_Z = '1500';
export const ENTRY_TITLE = '会走路的魔法城堡';
export const ENTRY_CTA = '点一下，走进去';
const PAUSE_TITLE = '暂歇片刻';
const PAUSE_SUB = '点击画面继续漫步';
const PAUSE_KEYS = 'WASD 漫步 · 鼠标 环视 · E 互动 · Shift 轻跑 · Esc 暂停';

const SERIF_FONT = '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif SC", Georgia, serif';
const PAPER_BG = 'radial-gradient(ellipse at 50% 48%, #f8f1e0 0%, #f4ecd8 62%, #e6d8be 100%)';
const PAPER_VEIL = 'radial-gradient(ellipse at 50% 48%, rgba(248, 241, 224, 0.72) 0%, rgba(244, 236, 216, 0.84) 100%)';
const INK_PRIMARY = '#3f3222';
const INK_MUTED = '#74634e';

export class Hud {
  private readonly pause: HTMLDivElement;
  private readonly pauseTitle: HTMLDivElement;
  private readonly pauseSub: HTMLDivElement;
  private readonly pauseKeys: HTMLDivElement;
  private readonly loading: HTMLDivElement;
  private readonly loadingLabel: HTMLSpanElement;
  private readonly prompt: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private readonly crosshair: HTMLDivElement;
  private paused = false;
  private hasEntered = false;
  private crosshairEnabled = true;
  private uiQuiet = false;
  private promptActive = false;

  constructor(root: HTMLElement) {
    // Child 0: Entry / pause paper veil (E1, E3)
    this.pause = document.createElement('div');
    this.pause.dataset.hud = 'pause';
    Object.assign(this.pause.style, {
      position: 'fixed', inset: '0', display: 'none', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: '14px',
      pointerEvents: 'none', zIndex: '500', background: PAPER_VEIL,
      backdropFilter: 'blur(3px)', color: INK_PRIMARY, fontFamily: SERIF_FONT,
      textAlign: 'center', transition: 'opacity 500ms ease',
    });

    this.pauseTitle = document.createElement('div');
    Object.assign(this.pauseTitle.style, {
      fontSize: '30px', letterSpacing: '0.22em', fontWeight: '400', color: INK_PRIMARY,
      textShadow: '0 1px 12px rgba(255, 250, 240, 0.9)',
    });
    this.pauseSub = document.createElement('div');
    Object.assign(this.pauseSub.style, {
      fontSize: '16px', letterSpacing: '0.16em', color: INK_MUTED,
      animation: 'haer-breathe 4.2s ease-in-out infinite',
    });
    this.pauseKeys = document.createElement('div');
    Object.assign(this.pauseKeys.style, {
      marginTop: '24px', fontSize: '13px', letterSpacing: '0.08em',
      color: 'rgba(116, 99, 78, 0.78)', display: 'none',
    });
    this.pauseKeys.textContent = PAUSE_KEYS;
    this.pause.append(this.pauseTitle, this.pauseSub, this.pauseKeys);
    this.renderPauseCopy();
    root.appendChild(this.pause);

    // Child 1: Paper-and-pigment loading overlay (E1)
    // Above the fader (z 1000) so it stays readable while the fader is opaque during the boot load.
    this.loading = document.createElement('div');
    this.loading.dataset.hud = 'loading';
    Object.assign(this.loading.style, {
      position: 'fixed', inset: '0', display: 'none', alignItems: 'center', justifyContent: 'center',
      pointerEvents: 'none', zIndex: LOADING_Z, background: PAPER_BG,
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '18px', letterSpacing: '0.14em',
    });
    const wash = document.createElement('div');
    Object.assign(wash.style, {
      position: 'absolute', width: '320px', height: '320px', borderRadius: '50%',
      background: 'radial-gradient(circle, rgba(162, 196, 134, 0.32) 0%, rgba(154, 188, 212, 0.22) 48%, rgba(244, 236, 216, 0) 72%)',
      animation: 'haer-bloom 3.6s ease-in-out infinite alternate',
      pointerEvents: 'none',
    });
    this.loadingLabel = document.createElement('span');
    Object.assign(this.loadingLabel.style, { position: 'relative', zIndex: '1' });
    this.loading.append(wash, this.loadingLabel);
    root.appendChild(this.loading);

    // Child 2: Quiet watercolour-paper interact prompt (E3, C5)
    this.prompt = document.createElement('div');
    this.prompt.dataset.hud = 'prompt';
    Object.assign(this.prompt.style, {
      position: 'fixed', left: '50%', top: 'calc(50% + 24px)', transform: 'translateX(-50%)',
      display: 'none', pointerEvents: 'none', zIndex: '400',
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '15px', letterSpacing: '0.08em',
      padding: '5px 14px', borderRadius: '999px',
      background: 'rgba(248, 241, 224, 0.82)',
      border: '1px solid rgba(116, 99, 78, 0.24)',
      boxShadow: '0 2px 10px rgba(63, 50, 34, 0.12)',
      whiteSpace: 'nowrap', opacity: '0', transition: 'opacity 260ms ease',
    });
    root.appendChild(this.prompt);

    // Child 3: Progressive bottom hint (E3)
    this.hint = document.createElement('div');
    this.hint.dataset.hud = 'hint';
    Object.assign(this.hint.style, {
      position: 'fixed', left: '50%', bottom: '42px', transform: 'translateX(-50%)',
      display: 'none', pointerEvents: 'none', zIndex: '400',
      color: INK_PRIMARY, fontFamily: SERIF_FONT, fontSize: '15px', letterSpacing: '0.14em',
      padding: '6px 16px', borderRadius: '999px',
      background: 'rgba(248, 241, 224, 0.72)',
      border: '1px solid rgba(116, 99, 78, 0.18)',
      whiteSpace: 'nowrap', opacity: '0', transition: 'opacity 700ms ease',
    });
    root.appendChild(this.hint);

    // Last child: Near-transparent resting crosshair that gently wakes up on targets (C5)
    this.crosshair = document.createElement('div');
    this.crosshair.dataset.hud = 'crosshair';
    Object.assign(this.crosshair.style, {
      position: 'fixed', left: '50%', top: '50%', width: '5px', height: '5px',
      marginLeft: '-2.5px', marginTop: '-2.5px', borderRadius: '50%',
      background: 'rgba(255, 251, 242, 0.92)',
      boxShadow: '0 0 0 1px rgba(63, 50, 34, 0.38)',
      opacity: '0.22', transition: 'opacity 260ms ease, transform 260ms ease',
      pointerEvents: 'none', zIndex: '400',
    });
    root.appendChild(this.crosshair);
    this.updateCrosshair();
  }

  /** Marks that the player has stepped into the painting at least once; later pauses show the compact pause copy. */
  markEntered(): void {
    if (this.hasEntered) return;
    this.hasEntered = true;
    this.renderPauseCopy();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.pause.style.display = paused ? 'flex' : 'none';
    if (paused) this.setHint(null);
    this.updateCrosshair();
  }

  /** Shows 'E ' + text just below the crosshair; null hides it. */
  setPrompt(text: string | null): void {
    this.promptActive = text !== null;
    if (text === null) {
      this.prompt.textContent = '';
      this.prompt.style.opacity = '0';
      this.prompt.style.display = 'none';
    } else {
      this.prompt.textContent = `E ${text}`;
      this.prompt.style.display = 'block';
      this.prompt.style.opacity = '1';
    }
    this.updateCrosshair();
  }

  /** Progressive quiet hint near the bottom of the screen; null hides it. */
  setHint(text: string | null): void {
    if (text === null || this.uiQuiet) {
      this.hint.textContent = '';
      this.hint.style.opacity = '0';
      this.hint.style.display = 'none';
    } else {
      this.hint.textContent = text;
      this.hint.style.display = 'block';
      this.hint.style.opacity = '1';
    }
  }

  /** Hides even the resting crosshair & hints when sitting quietly for a full minute (W4, C5). */
  setUiQuiet(quiet: boolean): void {
    if (this.uiQuiet === quiet) return;
    this.uiQuiet = quiet;
    if (quiet) this.setHint(null);
    this.updateCrosshair();
  }

  /** The crosshair is shown only while playing; still mode (no player) turns it off for good. */
  setCrosshairEnabled(enabled: boolean): void {
    this.crosshairEnabled = enabled;
    this.updateCrosshair();
  }

  private renderPauseCopy(): void {
    if (this.hasEntered) {
      this.pauseTitle.textContent = PAUSE_TITLE;
      this.pauseSub.textContent = PAUSE_SUB;
      this.pauseKeys.style.display = 'block';
    } else {
      this.pauseTitle.textContent = ENTRY_TITLE;
      this.pauseSub.textContent = ENTRY_CTA;
      this.pauseKeys.style.display = 'none';
    }
  }

  private updateCrosshair(): void {
    const visible = this.crosshairEnabled && !this.paused && !this.uiQuiet;
    this.crosshair.style.display = visible ? 'block' : 'none';
    this.crosshair.style.opacity = this.promptActive ? '0.88' : '0.22';
    this.crosshair.style.transform = this.promptActive ? 'scale(1.25)' : 'scale(1)';
  }

  setLoading(text: string | null): void {
    this.loadingLabel.textContent = text ?? '';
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
