import {
  VERTEX_COLOR_GIZMO_SELECTED_SHADER,
  VERTEX_COLOR_GIZMO_UNSELECTED_MATERIAL,
} from '../../godot/editors/vertexColorGizmoMaterials';
import type { Rgba } from '../../godot/math/math';
import type { SurfaceShaderSource } from '../spatialShader/surfaceShader';
import type { GizmoVariant } from './gizmoVariant';

/** @canonical The materials of a gizmo that a plugin draws in vertex colours, with one tint while unselected */
export function vertexColorGizmoLooks(
  unselectedTint: Pick<Rgba, 'r' | 'g' | 'b'>
): Record<GizmoVariant, SurfaceShaderSource> {
  const { r, g, b } = unselectedTint;
  return {
    unselected: {
      baseMaterial: {
        materialClass: 'StandardMaterial3D',
        address: null,
        properties: { ...VERTEX_COLOR_GIZMO_UNSELECTED_MATERIAL, albedo_color: `Color(${r}, ${g}, ${b}, 1)` },
        resources: {},
      },
    },
    selected: {
      shader: {
        code: VERTEX_COLOR_GIZMO_SELECTED_SHADER,
        file: 'the selected gizmo',
        parameters: {},
        textures: {},
      },
      renderPriority: 0,
    },
  };
}
