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
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

  /** Runs the loop; the frame callback is responsible for rendering. */
  start(frame: (dt: number, elapsed: number) => void): void {
    let last = performance.now();
    let elapsed = 0;
    const tick = (now: number) => {
      const dt = clampDt((now - last) / 1000);
      last = now;
      elapsed += dt;
      frame(dt, elapsed);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}
