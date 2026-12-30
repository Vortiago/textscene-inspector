/**
 * The looks of a gizmo material. Godot's `create_material` builds a selected and an unselected
 * variant of every gizmo colour, and the unselected one multiplies the colour's alpha by 0.3
 * (`editor/scene/3d/node_3d_editor_gizmos.cpp:919-920`). It builds them again in one grey colour for a
 * node the edited scene does not own (`:907-917`).
 */

export type GizmoVariant = 'selected' | 'unselected';

const UNSELECTED_ALPHA_FACTOR = 0.3;

/** The opacity of a gizmo part whose Godot colour has alpha `colourAlpha`, in `variant`. */
export function gizmoAlpha(variant: GizmoVariant, colourAlpha: number): number {
  return variant === 'unselected' ? colourAlpha * UNSELECTED_ALPHA_FACTOR : colourAlpha;
}

// node_3d_editor_gizmos.cpp:299
const VERTEX_ALPHA: Record<GizmoVariant, number> = { selected: 0.8, unselected: 0.2 };

/** The opacity of a gizmo part in a node's own material that takes the vertex colour of `add_vertices`. */
export function gizmoVertexAlpha(variant: GizmoVariant, colourAlpha: number): number {
  return colourAlpha * VERTEX_ALPHA[variant];
}
