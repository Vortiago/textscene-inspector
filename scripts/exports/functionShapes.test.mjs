import { describe, expect, it } from 'vitest';
import { functionShapes } from './functionShapes.mjs';

const CANONICAL = `export function intersect(a, b) {
  const kept = new Set();
  for (const item of a) if (b.has(item)) kept.add(item);
  return kept;
}
`;

const shapeOf = (text, name) => functionShapes('file.ts', text).get(name);

describe('functionShapes', () => {
  it('gives a copy with renamed identifiers the shape of the original', () => {
    const copy = `const common = (left, right) => {
  const out = new Set();
  for (const value of left) if (right.has(value)) out.add(value);
  return out;
};
`;
    expect(shapeOf(copy, 'common')).toBe(shapeOf(CANONICAL, 'intersect'));
  });

  it('gives a function with other statements another shape', () => {
    const other = `function union(a, b) {
  const kept = new Set(a);
  for (const item of b) if (!kept.has(item)) kept.add(item);
  return kept;
}
`;
    expect(shapeOf(other, 'union')).not.toBe(shapeOf(CANONICAL, 'intersect'));
  });

  it('gives a function that calls other methods in the same structure another shape', () => {
    const other = `function difference(a, b) {
  const kept = new Set();
  for (const item of a) if (b.includes(item)) kept.delete(item);
  return kept;
}
`;
    expect(shapeOf(other, 'difference')).not.toBe(shapeOf(CANONICAL, 'intersect'));
  });

  it('gives no shape to a function too small to be a helper worth reusing', () => {
    expect(shapeOf('function first(list) {\n  return list[0];\n}\n', 'first')).toBeUndefined();
  });
});
