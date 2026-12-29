import { useGizmoDrawn } from '../../../../r3f/hooks/useGizmoState';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';

// ray_cast_2d.cpp:166, shape_cast_2d.cpp:224, pin_joint_2d.cpp:42
/**
 * Whether a node draws what Godot draws in the editor, and in a game under Visible Collision Shapes.
 *
 * @canonical Gate a drawing that either the Gizmos or the Collisions toggle shows
 */
export function useShowsEditorDrawing(): boolean {
  const { collisions } = useViewShow();
  const isGizmoDrawn = useGizmoDrawn('every-node');
  return collisions || isGizmoDrawn;
}
