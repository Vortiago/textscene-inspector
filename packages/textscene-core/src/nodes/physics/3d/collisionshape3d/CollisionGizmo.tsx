import { useMemo } from 'react';
import * as THREE from 'three';
import type { Shape3DResource } from '../../../../resources/shapes/shape3d';
import { useConvexDebugLines } from '../../shared/useConvexDebugLines';
import { shapeDebugLines } from '../../shared/shapeDebugLines';
import { GizmoLine } from '../../../../r3f/components/GizmoLine';

interface CollisionGizmoProps {
  shape: Shape3DResource;
  /** The node's `debug_color`, already resolved to a three colour. */
  color: THREE.Color;
  /** The alpha of the node's `debug_color`, which the lines blend at. */
  opacity: number;
}

export function CollisionGizmo({ shape, color, opacity }: CollisionGizmoProps) {
  switch (shape.type) {
    case 'BoxShape3D':
    case 'CapsuleShape3D':
    case 'SphereShape3D':
    case 'CylinderShape3D':
    case 'WorldBoundaryShape3D':
    case 'HeightMapShape3D':
    case 'SeparationRayShape3D':
    case 'ConcavePolygonShape3D':
      return <ShapeLines shape={shape} color={color} opacity={opacity} />;
    case 'ConvexPolygonShape3D':
      return <ConvexHullLines shape={shape} color={color} opacity={opacity} />;
  }
}

/** The lines of Godot's `get_debug_mesh_lines()`, which its editor collision overlay draws for a shape. */
function ShapeLines({ shape, color, opacity }: CollisionGizmoProps) {
  const positions = useMemo(() => shapeDebugLines(shape), [shape]);
  return positions && <GizmoLine positions={positions} color={color} opacity={opacity} />;
}

/** The hull edges of a convex shape, which draw once the lazy hull builder loads. */
function ConvexHullLines({ shape, color, opacity }: CollisionGizmoProps) {
  const positions = useConvexDebugLines(shape);
  return positions && <GizmoLine positions={positions} color={color} opacity={opacity} />;
}
