import * as THREE from 'three';
import { FRAME, PLAYER, RENDER } from '../config';

export function clampDt(rawSeconds: number): number {
  return Math.min(Math.max(rawSeconds, 0), FRAME.maxDt);
}

export function computeViewport(cssW: number, cssH: number, dpr: number) {
  const width = Math.max(1, cssW);
  const height = Math.max(1, cssH);
  return { width, height, pixelRatio: Math.min(dpr, RENDER.maxPixelRatio), aspect: width / height };
}

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  private readonly resizeCbs: Array<(w: number, h: number) => void> = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // three r187 removed PCFSoft (it fell back to this anyway)
    this.camera = new THREE.PerspectiveCamera(PLAYER.fovDeg, 1, 0.05, 2000);
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  onResize(cb: (w: number, h: number) => void): void {
    this.resizeCbs.push(cb);
  }

  private resize(): void {
    const v = computeViewport(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(v.pixelRatio);
    this.renderer.setSize(v.width, v.height, false);
    this.camera.aspect = v.aspect;
    this.camera.updateProjectionMatrix();
    for (const cb of this.resizeCbs) cb(v.width, v.height);
  }

  /** Runs the loop (an exception in `frame` is logged once per distinct message and the loop continues); the frame callback is responsible for rendering. */
  start(frame: (dt: number, elapsed: number) => void): void {
    let last = performance.now();
    let elapsed = 0;
    const reported = new Set<string>();
    const tick = (now: number) => {
      const dt = clampDt((now - last) / 1000);
      last = now;
      elapsed += dt;
      // Queue the next frame first so one throwing frame cannot stop the loop.
      requestAnimationFrame(tick);
      try {
        frame(dt, elapsed);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!reported.has(msg)) {
          reported.add(msg);
          console.error('Frame failed (loop keeps running):', err);
        }
      }
    };
    requestAnimationFrame(tick);
  }
}
