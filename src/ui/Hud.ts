export const LOADING_TEXT = '正在展开草原…';
const PAUSE_TEXT = '点击继续 · WASD 移动 · Shift 奔跑 · 空格 跳跃 · Esc 暂停';

export class Hud {
  private readonly pause: HTMLDivElement;
  private readonly loading: HTMLDivElement;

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
    this.loading = layer('900', 'rgba(0,0,0,0.6)');
  }

  setPaused(paused: boolean): void {
    this.pause.style.display = paused ? 'flex' : 'none';
  }

  setLoading(text: string | null): void {
    this.loading.textContent = text ?? '';
    this.loading.style.display = text === null ? 'none' : 'flex';
  }
}

/** Shows the loading overlay while `task` runs; always hides it afterwards (errors propagate). */
export async function loadWithOverlay<T>(hud: Hud, task: () => Promise<T>): Promise<T> {
  hud.setLoading(LOADING_TEXT);
  try {
    return await task();
  } finally {
    hud.setLoading(null);
  }
}
