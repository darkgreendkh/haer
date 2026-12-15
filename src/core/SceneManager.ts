import { FADE_MS } from '../config';
import type { GameScene, SceneContext, SceneFactory, SpawnPoint } from './GameScene';

export const LOAD_FAILED_TEXT = '场景加载失败，请刷新页面重试';

export interface Fader {
  out(ms: number): Promise<void>;
  in(ms: number): Promise<void>;
  showMessage(text: string | null): void;
}

type Entry =
  | { state: 'loading'; cancelled: boolean; promise: Promise<boolean> }
  | { state: 'ready'; scene: GameScene };

export class SceneManager {
  private readonly factories = new Map<string, SceneFactory>();
  private readonly entries = new Map<string, Entry>();
  private _current: GameScene | null = null;
  private _busy = false;

  constructor(private readonly deps: {
    fader: Fader;
    context: SceneContext;
    onEnter: (scene: GameScene, spawn: SpawnPoint) => void;
    /** A paper-fade switch away from `scene` is starting (not called on the very first entry). */
    onLeave?: (scene: GameScene) => void;
    onSwap: (scene: GameScene, at: SpawnPoint, portalId: string) => void;
  }) {}

  register(id: string, factory: SceneFactory): void {
    this.factories.set(id, factory);
  }

  has(id: string): boolean {
    return this.factories.has(id);
  }

  get current(): GameScene | null { return this._current; }
  get busy(): boolean { return this._busy; }

  isReady(id: string): boolean {
    return this.entries.get(id)?.state === 'ready';
  }

  resident(id: string): GameScene | null {
    const entry = this.entries.get(id);
    return entry?.state === 'ready' ? entry.scene : null;
  }

  preload(id: string): Promise<boolean> {
    const existing = this.entries.get(id);
    if (existing?.state === 'ready') return Promise.resolve(true);
    if (existing?.state === 'loading') return existing.promise;

    const factory = this.factories.get(id);
    if (!factory) return Promise.resolve(false);

    const entry: { state: 'loading'; cancelled: boolean; promise: Promise<boolean> } = {
      state: 'loading',
      cancelled: false,
      promise: Promise.resolve(false),
    };
    this.entries.set(id, entry);

    entry.promise = (async (): Promise<boolean> => {
      let scene: GameScene | null = null;
      try {
        const created = factory();
        scene = created instanceof Promise ? await created : created;
        if (entry.cancelled) {
          try { scene.dispose(); } catch { /* ignore */ }
          return false;
        }
        await scene.load(this.deps.context);
        if (entry.cancelled) {
          try { scene.dispose(); } catch { /* ignore */ }
          return false;
        }
        this.entries.set(id, { state: 'ready', scene });
        return true;
      } catch (err) {
        if (scene) {
          try { scene.dispose(); } catch { /* ignore */ }
        }
        if (this.entries.get(id) === entry) this.entries.delete(id);
        if (!entry.cancelled) console.error(err);
        return false;
      }
    })();

    return entry.promise;
  }

  release(id: string): void {
    if (this._current?.id === id) return;
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    if (entry.state === 'loading') {
      entry.cancelled = true;
    } else {
      entry.scene.dispose();
    }
  }

  swap(id: string, at: SpawnPoint, portalId: string): boolean {
    if (this._busy) return false;
    const entry = this.entries.get(id);
    if (entry?.state !== 'ready') return false;
    this._current = entry.scene;
    this.deps.onSwap(entry.scene, at, portalId);
    return true;
  }

  async goTo(id: string, spawnId?: string): Promise<boolean> {
    if (this._busy) return false;
    const factory = this.factories.get(id);
    if (!factory) throw new Error(`Unknown scene: ${id}`);
    this._busy = true;
    let next: GameScene | null = null;
    let nextWasResident = false;
    try {
      const { fader, context, onEnter } = this.deps;
      // Nothing to fade away on the very first entry (the caller keeps the fader opaque while booting).
      if (this._current) {
        this.deps.onLeave?.(this._current);
        await fader.out(FADE_MS);
      }

      // Clear _current first so old is considered gone even if dispose throws.
      if (this._current && this._current.id !== id) {
        this._current = null;
      }
      // Dispose every other resident scene and cancel every other pending preload.
      for (const [otherId, entry] of [...this.entries.entries()]) {
        if (otherId === id) continue;
        this.entries.delete(otherId);
        if (entry.state === 'loading') {
          entry.cancelled = true;
        } else {
          entry.scene.dispose();
        }
      }

      const existing = this.entries.get(id);
      if (existing?.state === 'ready') {
        next = existing.scene;
        nextWasResident = true;
      } else if (existing?.state === 'loading') {
        const ok = await existing.promise;
        const after = this.entries.get(id);
        if (ok && after?.state === 'ready') {
          next = after.scene;
          nextWasResident = true;
        }
      }

      if (!next) {
        const created = factory();
        next = created instanceof Promise ? await created : created;
        await next.load(context, spawnId);
        this.entries.set(id, { state: 'ready', scene: next });
      }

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
        if (!nextWasResident) {
          const curEntry = this.entries.get(id);
          if (curEntry?.state === 'ready' && curEntry.scene === next) {
            this.entries.delete(id);
          }
          try { next.dispose(); } catch { /* keep the original error */ }
        }
      }
      this.deps.fader.showMessage(LOAD_FAILED_TEXT);
      throw err;
    } finally {
      this._busy = false;
    }
  }
}
