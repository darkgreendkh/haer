import { expect, test } from 'vitest';
import { COLOR_SCRIPTS, getColorScript } from '../../src/render/colorScript';

test('every scene has a dedicated watercolour colour script and unknown ids fall back to grassland', () => {
  for (const id of ['grassland', 'interior', 'seaside', 'starlake', 'raingarden', 'snowpeak']) {
    const s = getColorScript(id);
    expect(s).toBe(COLOR_SCRIPTS[id]);
    expect(s.splitStrength).toBeGreaterThan(0);
    expect(s.paperGrain).toBeGreaterThan(0);
  }
  expect(getColorScript('unknown-world')).toBe(COLOR_SCRIPTS.grassland);
});
