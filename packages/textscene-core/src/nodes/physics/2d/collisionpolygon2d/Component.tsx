import { useMemo } from 'react';
import { useOptionalHierarchy } from '../../../../r3f/contexts/HierarchyContext';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { usePublishEditRect } from '../../../../r3f/editRect/editRects';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';
import { memoisedImport } from '../../../../resources/memoisedImport';
import { moduleOf, useLazyModuleState } from '../../../../resources/useLazyModule';
import { ShapePartsNode } from '../../../../r3f/shapeDrawing/ShapePartsNode';
import { collisionPolygon2DEditRect } from './editRect';
import type { CollisionPolygon2DProperties } from './types';

// Lazy: the convex partition stays off the first paint until a polygon shows.
const loadPolygonParts = memoisedImport(() => import('./polygonParts'));

export function CollisionPolygon2D({ node, children }: NodeComponentProps) {
  const { polygon, build_mode, one_way_collision } = node.properties as CollisionPolygon2DProperties;
  usePublishEditRect(useMemo(() => collisionPolygon2DEditRect(polygon), [polygon]));
  const { collisions: isShown } = useViewShow();
  const lazy = moduleOf(useLazyModuleState(loadPolygonParts, isShown));
  const scene = useOptionalHierarchy()?.sceneGraph ?? polygon;
  const parts = useMemo(
    () => lazy?.polygonParts({ polygon, build_mode, one_way_collision }, scene) ?? null,
    [lazy, polygon, build_mode, one_way_collision, scene]
  );
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
