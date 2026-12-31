import { describe, expect, it } from 'vitest';
import { VERTEX_COLOR_GIZMO_SELECTED_SHADER } from '../../godot/editors/vertexColorGizmoMaterials';
import { vertexColorGizmoLooks } from './vertexColorGizmoLooks';

const TINT = { r: 0.6, g: 0.8, b: 0.9 };

describe('vertexColorGizmoLooks', () => {
  it('tints the vertex colours of an unselected gizmo at full alpha', () => {
    expect(vertexColorGizmoLooks(TINT).unselected).toMatchObject({
      baseMaterial: {
        properties: { vertex_color_use_as_albedo: 'true', albedo_color: 'Color(0.6, 0.8, 0.9, 1)' },
      },
    });
  });

  it('draws a selected gizmo with the shader over the scene, and no tint', () => {
    const { shader } = vertexColorGizmoLooks(TINT).selected;
    expect(shader?.code).toBe(VERTEX_COLOR_GIZMO_SELECTED_SHADER);
    expect(shader?.parameters).toEqual({});
  });

  it('gives each plugin its own tint (edge case)', () => {
    const black = vertexColorGizmoLooks({ r: 0, g: 0, b: 0 }).unselected;
    expect(black).toMatchObject({ baseMaterial: { properties: { albedo_color: 'Color(0, 0, 0, 1)' } } });
    expect(black).not.toEqual(vertexColorGizmoLooks(TINT).unselected);
  });
});
