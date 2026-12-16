import type { Fader } from './SceneManager';

const PAPER_BG = 'radial-gradient(ellipse at 50% 48%, #f8f1e0 0%, #f4ecd8 60%, #e7dac0 100%)';
const FADE_EASE = 'cubic-bezier(0.4, 0, 0.2, 1)';
const SERIF_FONT = '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif SC", Georgia, serif';

export class DomFader implements Fader {
  private readonly overlay: HTMLDivElement;
  private readonly message: HTMLDivElement;

  constructor(root: HTMLElement) {
    this.overlay = document.createElement('div');
    Object.assign(this.overlay.style, {
      position: 'fixed', inset: '0', background: PAPER_BG, opacity: '0',
      pointerEvents: 'none', zIndex: '1000', display: 'flex',
      alignItems: 'center', justifyContent: 'center',
    });
    this.message = document.createElement('div');
    Object.assign(this.message.style, {
      color: '#4a3b28', fontSize: '19px', fontFamily: SERIF_FONT, letterSpacing: '0.08em',
    });
    this.overlay.appendChild(this.message);
    root.appendChild(this.overlay);
  }

  out(ms: number): Promise<void> { return this.fadeTo(1, ms); }
  in(ms: number): Promise<void> { return this.fadeTo(0, ms); }

  showMessage(text: string | null): void {
    this.message.textContent = text ?? '';
    this.overlay.style.transition = 'none';
    this.overlay.style.opacity = text !== null ? '1' : '0';
    this.overlay.style.pointerEvents = text !== null ? 'auto' : 'none';
  }

  private fadeTo(opacity: number, ms: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.overlay.removeEventListener('transitionend', finish);
        clearTimeout(timer);
        resolve();
      };
      // transitionend may never fire in background tabs, so also use a timeout.
      const timer = setTimeout(finish, ms + 60);
      this.overlay.addEventListener('transitionend', finish);
      this.overlay.style.transition = ms > 0 ? `opacity ${ms}ms ${FADE_EASE}` : 'none';
      this.overlay.style.pointerEvents = opacity === 1 ? 'auto' : 'none';
      this.overlay.style.opacity = String(opacity);
    });
  }
}
