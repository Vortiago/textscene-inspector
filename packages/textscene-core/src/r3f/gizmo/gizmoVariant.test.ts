import { describe, expect, it } from 'vitest';
import { gizmoAlpha, gizmoVertexAlpha } from './gizmoVariant';

describe('gizmoAlpha', () => {
  it('keeps the colour alpha of a selected gizmo', () => {
    expect(gizmoAlpha('selected', 0.9)).toBe(0.9);
  });

  it('multiplies the colour alpha of an unselected gizmo by 0.3', () => {
    expect(gizmoAlpha('unselected', 0.5)).toBeCloseTo(0.15, 10);
  });
});

describe('gizmoVertexAlpha', () => {
  // node_3d_editor_gizmos.cpp:299
  it.each([
    ['selected', 0.5, 0.4],
    ['unselected', 0.5, 0.1],
    ['selected', 0, 0],
  ] as const)('gives a %s gizmo of alpha %d the alpha %d', (variant, alpha, expected) => {
    expect(gizmoVertexAlpha(variant, alpha)).toBeCloseTo(expected, 10);
  });
});
