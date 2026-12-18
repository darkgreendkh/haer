export interface JournalEntry {
  id: string;
  sceneId: string;
  worldName: string;
  dateText: string;
  /** L6: the place's season when the photo was taken ("初冬"); absent on entries from before seasons. */
  seasonText?: string;
  note: string;
  thumbUrl: string;
  createdAt: number;
}

const DB_NAME = 'haer-travel-journal';
const STORE_NAME = 'entries';
const MAX_ENTRIES = 24;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Travel sketchbook persistence (M3): stores captured photo thumbnails in IndexedDB with a clean
 * in-memory fallback for headless tests or restricted browser modes. No counters or checklists.
 */
export class JournalStore {
  private readonly memory: JournalEntry[] = [];

  async add(entry: JournalEntry): Promise<void> {
    this.memory.unshift(entry);
    if (this.memory.length > MAX_ENTRIES) this.memory.length = MAX_ENTRIES;
    const db = await openDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(entry);
        // The sketchbook only ever shows the newest MAX_ENTRIES pages: let older ones go so storage stays small.
        const all = store.getAll();
        all.onsuccess = () => {
          const items = (all.result as JournalEntry[]) ?? [];
          if (items.length <= MAX_ENTRIES) return;
          items.sort((a, b) => b.createdAt - a.createdAt);
          for (const old of items.slice(MAX_ENTRIES)) store.delete(old.id);
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    db.close();
  }

  async list(): Promise<JournalEntry[]> {
    const db = await openDb();
    if (!db) return [...this.memory];
    const items = await new Promise<JournalEntry[]>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve((req.result as JournalEntry[]) ?? []);
        req.onerror = () => resolve([...this.memory]);
      } catch {
        resolve([...this.memory]);
      }
    });
    db.close();
    items.sort((a, b) => b.createdAt - a.createdAt);
    return items.slice(0, MAX_ENTRIES);
  }
}
