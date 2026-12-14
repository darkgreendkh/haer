export interface Params {
  style: 'A' | 'B' | 'C';
  still: boolean;
  debug: boolean;
  scene: string;
}

export function parseParams(search: string): Params {
  const q = new URLSearchParams(search);
  const s = (q.get('style') ?? '').toUpperCase();
  const style = s === 'A' || s === 'B' ? s : 'C';
  const sceneParam = q.get('scene');
  return {
    style,
    still: q.get('still') === '1',
    debug: q.get('debug') === '1',
    scene: sceneParam && sceneParam.length > 0 ? sceneParam : 'grassland',
  };
}
