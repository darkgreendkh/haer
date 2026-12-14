import { FADE_MS } from '../config';
import type { GameScene, SceneContext, SceneFactory, SpawnPoint } from './GameScene';

export const LOAD_FAILED_TEXT = '场景加载失败，请刷新页面重试';

export interface Fader {
  out(ms: number): Promise<void>;
  in(ms: number): Promise<void>;
  showMessage(text: string | null): void;
}

export class SceneManager {
  private readonly factories = new Map<string, SceneFactory>();
  private _current: GameScene | null = null;
  private _busy = false;

  constructor(private readonly deps: {
    fader: Fader;
    context: SceneContext;
    onEnter: (scene: GameScene, spawn: SpawnPoint) => void;
  }) {}

  register(id: string, factory: SceneFactory): void {
    this.factories.set(id, factory);
  }

  has(id: string): boolean {
    return this.factories.has(id);
  }

  get current(): GameScene | null { return this._current; }
  get busy(): boolean { return this._busy; }

  async goTo(id: string, spawnId?: string): Promise<boolean> {
    if (this._busy) return false;
    const factory = this.factories.get(id);
    if (!factory) throw new Error(`Unknown scene: ${id}`);
    this._busy = true;
    let next: GameScene | null = null;
    try {
      const { fader, context, onEnter } = this.deps;
      // Nothing to fade away on the very first entry (the caller keeps the fader opaque while booting).
      if (this._current) await fader.out(FADE_MS);
      if (this._current) {
        const old = this._current;
        this._current = null; // cleared first: old is considered gone even if dispose throws
        old.dispose();
      }
      next = factory();
      await next.load(context, spawnId);
      this._current = next;
      onEnter(next, next.getSpawn(spawnId));
      await fader.in(FADE_MS);
      return true;
    } catch (err) {
      // If the failure happened before the old scene was disposed (e.g. fader.out
      // rejected), _current still holds it and is kept as-is so nothing leaks.
      // A half-loaded new scene is disposed here; its dispose errors are swallowed.
      if (next) {
        if (this._current === next) this._current = null;
        try { next.dispose(); } catch { /* keep the original error */ }
      }
      this.deps.fader.showMessage(LOAD_FAILED_TEXT);
      throw err;
    } finally {
      this._busy = false;
    }
  }
}
