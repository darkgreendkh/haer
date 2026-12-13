export interface Params {
  style: 'A' | 'B' | 'C';
  still: boolean;
  debug: boolean;
}

export function parseParams(search: string): Params {
  const q = new URLSearchParams(search);
  const s = (q.get('style') ?? '').toUpperCase();
  const style = s === 'B' || s === 'C' ? s : 'A';
  return { style, still: q.get('still') === '1', debug: q.get('debug') === '1' };
}
