import { expect, test } from 'vitest';
import { LOADING_TEXT } from '../../src/ui/Hud';
import { SeasonGreeter, loadingTextFor, seasonLineFor, seasonNameOf, seasonTurnKey } from '../../src/ui/seasonWords';

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
}

test('the loading line names the world being booted into, and keeps the meadow for the meadow', () => {
  expect(loadingTextFor('grassland')).toBe(LOADING_TEXT);
  expect(loadingTextFor('raingarden')).toBe('正在展开雨中花园…');
  expect(loadingTextFor('interior')).toBe('正在展开魔法城堡…');
  expect(loadingTextFor('nowhere')).toBe(LOADING_TEXT);
});

test('the entry line names the place you are about to enter', () => {
  const dec = new Date(2026, 11, 18);
  expect(seasonLineFor('grassland', 'auto', dec)).toBe('此刻草原正值初冬');
  expect(seasonLineFor('starlake', 'auto', dec)).toBe('此刻星空下的湖正值初冬');
  expect(seasonLineFor('interior', 'auto', dec)).toBe('此刻城堡外正值初冬');
  expect(seasonLineFor('seaside', 'spring', dec)).toBe('此刻海边小镇正值春日');
});

test('a calendar winter is one turn from December to February; a pinned season is its own', () => {
  expect(seasonTurnKey('auto', new Date(2026, 11, 18))).toBe('winter-2026');
  expect(seasonTurnKey('auto', new Date(2027, 0, 20))).toBe('winter-2026');
  expect(seasonTurnKey('auto', new Date(2027, 3, 1))).toBe('spring-2027');
  expect(seasonTurnKey('autumn', new Date(2027, 3, 1))).toBe('autumn-pinned');
  expect(seasonNameOf('auto', new Date(2026, 6, 1))).toBe('summer');
});

test('each place is greeted once per turn of the seasons, remembered across visits', () => {
  const store = memoryStore();
  const dec = new Date(2026, 11, 18);
  const g = new SeasonGreeter(store);
  const first = g.onArrive('grassland', 'auto', dec);
  expect(first?.name).toBe('初冬的辽阔草原');
  expect(first?.subtitle).toContain('雪');
  expect(g.onArrive('grassland', 'auto', new Date(2027, 0, 5))).toBeNull();
  // Another place keeps its own turn, with its own line.
  expect(g.onArrive('starlake', 'auto', dec)?.subtitle).toBe('湖边落了雪，夜更静了');
  // Indoors has no season of its own.
  expect(g.onArrive('interior', 'auto', dec)).toBeNull();

  const again = new SeasonGreeter(store);
  expect(again.onArrive('grassland', 'auto', dec)).toBeNull();
  expect(again.onArrive('grassland', 'auto', new Date(2027, 2, 20))?.name).toBe('初春的辽阔草原');
});

test('a broken or missing store never stops the greeting', () => {
  const bad = { getItem: () => '{not json', setItem: () => { throw new Error('full'); } };
  expect(new SeasonGreeter(bad).onArrive('seaside', 'winter', new Date(2026, 5, 1))?.name).toBe('冬日的海边小镇');
  expect(new SeasonGreeter(null).onArrive('seaside', 'auto', new Date(2026, 5, 1))).not.toBeNull();
});
