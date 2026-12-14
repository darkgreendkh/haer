const REPORT_INTERVAL = 0.5;
/** Frames in the first seconds after load include shader compiles and are ignored by the running minimum. */
const WARMUP_SECONDS = 2;

export function formatDebug(fps: number, calls: number, triangles: number, worstFps?: number, minFps?: number): string {
  let text = `FPS ${Math.round(fps)}\nDraw calls ${calls}\nTriangles ${triangles}`;
  if (worstFps !== undefined) text += `\nWorst frame ${Math.round(worstFps)} FPS`;
  if (minFps !== undefined) text += `\nMin FPS ${Number.isFinite(minFps) ? Math.round(minFps) : '-'}`;
  return text;
}

/** Small top-left stats panel, refreshed about twice a second. */
export class DebugPanel {
  private readonly el: HTMLDivElement;
  private acc = 0;
  private frames = 0;
  private maxDt = 0;
  private sinceLoad = 0;
  private minFps = Infinity;

  constructor(root: HTMLElement) {
    this.el = document.createElement('div');
    Object.assign(this.el.style, {
      position: 'fixed', top: '0px', left: '0px', zIndex: '2000', padding: '4px 8px',
      font: '12px monospace', whiteSpace: 'pre', color: '#0f0',
      background: 'rgba(0,0,0,0.6)', pointerEvents: 'none',
    });
    root.appendChild(this.el);
  }

  /** Call once per frame after rendering, with the frame's renderer.info totals. */
  frame(dt: number, calls: number, triangles: number): void {
    this.acc += dt;
    this.sinceLoad += dt;
    this.frames++;
    this.maxDt = Math.max(this.maxDt, dt);
    if (this.sinceLoad > WARMUP_SECONDS && dt > 0) this.minFps = Math.min(this.minFps, 1 / dt);
    if (this.acc < REPORT_INTERVAL - 1e-9) return;
    this.el.textContent = formatDebug(
      this.frames / this.acc, calls, triangles, this.maxDt > 0 ? 1 / this.maxDt : Infinity, this.minFps,
    );
    this.acc = 0;
    this.frames = 0;
    this.maxDt = 0;
  }
}
