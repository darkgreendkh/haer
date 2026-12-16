import { expect, test } from 'vitest';
import { JournalStore } from '../../src/core/journalStore';

test('journal store saves and lists captured entries in newest-first order without IndexedDB', async () => {
  const store = new JournalStore();
  expect(await store.list()).toEqual([]);

  await store.add({
    id: 'a',
    sceneId: 'grassland',
    worldName: '风吹草地',
    dateText: '2026.05.01',
    note: '晴朗的午后',
    thumbUrl: 'data:image/jpeg;base64,AAA',
    createdAt: 1000,
  });
  await store.add({
    id: 'b',
    sceneId: 'starlake',
    worldName: '星空下的湖',
    dateText: '2026.05.02',
    note: '',
    thumbUrl: 'data:image/jpeg;base64,BBB',
    createdAt: 2000,
  });

  const list = await store.list();
  expect(list.map((e) => e.id)).toEqual(['b', 'a']);
});
