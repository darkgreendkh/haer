const REPORT_INTERVAL = 0.5;

export function formatDebug(fps: number, calls: number, triangles: number): string {
  return `FPS ${Math.round(fps)}\nDraw calls ${calls}\nTriangles ${triangles}`;
}

/** Small top-left stats panel, refreshed about twice a second. */
export class DebugPanel {
  private readonly el: HTMLDivElement;
  private acc = 0;
  private frames = 0;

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
    this.frames++;
    if (this.acc < REPORT_INTERVAL - 1e-9) return;
    this.el.textContent = formatDebug(this.frames / this.acc, calls, triangles);
    this.acc = 0;
    this.frames = 0;
  }
}
