import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseLabel3D } from './parser';
import { useGlyphMaterialProperties } from './glyphMaterial';
import type { Label3DProperties } from './types';

const LABEL = parseLabel3D(
  { type: 'node', attributes: { type: 'Label3D', name: 'Label' } },
  { text: '"Hello"' }
);

function materialAcross(first: Label3DProperties, next: Label3DProperties) {
  const { result, rerender } = renderHook(({ properties }) => useGlyphMaterialProperties(properties), {
    initialProps: { properties: first },
  });
  const before = result.current;
  rerender({ properties: next });
  return { before, after: result.current };
}

describe('useGlyphMaterialProperties', () => {
  it('keeps the material across a text edit, which sets no material flag', () => {
    const { before, after } = materialAcross(LABEL, { ...LABEL, text: 'World' });

    expect(after).toBe(before);
  });

  it('builds the material again for a flag get_material_for_2d reads', () => {
    const { before, after } = materialAcross(LABEL, { ...LABEL, shaded: !LABEL.shaded });

    expect(after).not.toBe(before);
  });
});
