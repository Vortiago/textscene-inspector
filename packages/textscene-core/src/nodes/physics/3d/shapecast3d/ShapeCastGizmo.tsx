/**
 * The ShapeCast3D editor gizmo, per shape_cast_3d_gizmo_plugin.cpp:60-66: the origin→target sweep
 * line first, then the shape's debug wireframe at the sweep's end, where the safe fraction of 1 of
 * the editor pose puts it (shape_cast_3d.cpp:498-515). The node's own debug material never varies.
 */

import { useMemo } from 'react';
import type { Shape3DResource } from '../../../../resources/shapes/shape3d';
import { GizmoLine } from '../../../../r3f/components/GizmoLine';
import type { Rgba } from '../../../../godot/math/math.js';
import type { Vector3 } from '../../../../godot/math/vector.js';
import { castTargetLine } from '../../shared/castTarget';
import { useCastGizmoLook, type CastGizmoLook } from '../../shared/castGizmoLook';
import { shapeDebugLines } from '../../shared/shapeDebugLines';
import { convexShapePoints } from '../../shared/convexShapePoints';
import { useConvexDebugMesh } from '../../shared/useConvexDebugMesh';

interface ShapeCastGizmoProps {
  /** The effective `target_position`, Godot's default when unauthored. */
  target: Vector3;
  /** The shape resource, or null while it is absent, still loading, or no Shape3D. */
  shape: Shape3DResource | null;
  /** The authored `debug_shape_custom_color`, undefined when unauthored. */
  customColor?: Rgba;
  /** Whether the sweep casts. Godot default true, per shape_cast_3d.h:41. */
  enabled: boolean;
}

export function ShapeCastGizmo({ target, shape, customColor, enabled }: ShapeCastGizmoProps) {
  const look = useCastGizmoLook(customColor, enabled);
  const line = useMemo(() => castTargetLine(target), [target]);
  return (
    <>
      {line && <GizmoLine positions={line} color={look.color} opacity={look.opacity} />}
      {/* shape_cast_3d.cpp:502-507 */}
      <group position={[target.x, target.y, target.z]}>
        {shape && <ShapeWireframe shape={shape} look={look} />}
      </group>
    </>
  );
}

interface ShapeWireframeProps {
  shape: Shape3DResource;
  look: CastGizmoLook;
}

function ShapeWireframe(props: ShapeWireframeProps) {
  return props.shape.type === 'ConvexPolygonShape3D' ? (
    <ConvexHullWireframe {...props} />
  ) : (
    <SyncWireframe {...props} />
  );
}

function SyncWireframe({ shape, look }: ShapeWireframeProps) {
  const lines = useMemo(() => shapeDebugLines(shape), [shape]);
  return lines && <GizmoLine positions={lines} color={look.color} opacity={look.opacity} />;
}

/** The wireframe of a convex shape, which draws once the lazy hull builder loads. */
function ConvexHullWireframe({ shape, look }: ShapeWireframeProps) {
  const hull = useConvexDebugMesh(convexShapePoints(shape));
  return hull && <GizmoLine positions={hull.lines} color={look.color} opacity={look.opacity} />;
}
