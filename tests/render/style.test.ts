import { expect, test } from 'vitest';
import { STYLE_PRESETS, applyStyle, currentStyle, styleUniforms } from '../../src/render/style';

test('applyStyle updates shared uniforms', () => {
  applyStyle(STYLE_PRESETS.B);
  expect(styleUniforms.uPaperStrength.value).toBe(0.2);
  expect(styleUniforms.uOutlineWidth.value).toBe(0.01);
  expect(currentStyle()).toEqual(STYLE_PRESETS.B);
});
