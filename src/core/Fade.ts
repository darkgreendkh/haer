import type { Fader } from './SceneManager';

export class DomFader implements Fader {
  private readonly overlay: HTMLDivElement;
  private readonly message: HTMLDivElement;

  constructor(root: HTMLElement) {
    this.overlay = document.createElement('div');
    Object.assign(this.overlay.style, {
      position: 'fixed', inset: '0', background: '#f4ecd8', opacity: '0',
      pointerEvents: 'none', zIndex: '1000', display: 'flex',
      alignItems: 'center', justifyContent: 'center',
    });
    this.message = document.createElement('div');
    Object.assign(this.message.style, { color: '#3a2e1c', fontSize: '18px' });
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
      const timer = setTimeout(finish, ms + 50);
      this.overlay.addEventListener('transitionend', finish);
      this.overlay.style.transition = `opacity ${ms}ms linear`;
      this.overlay.style.pointerEvents = opacity === 1 ? 'auto' : 'none';
      this.overlay.style.opacity = String(opacity);
    });
  }
}
