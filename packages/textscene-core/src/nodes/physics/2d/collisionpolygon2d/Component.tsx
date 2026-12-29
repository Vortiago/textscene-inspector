import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';
import { memoisedImport } from '../../../../resources/memoisedImport';
import { moduleOf, useLazyModuleState } from '../../../../resources/useLazyModule';
import { ShapePartsNode } from '../../../../r3f/shapeDrawing/ShapePartsNode';
import type { CollisionPolygon2DProperties } from './types';

// Lazy: the convex partition stays off the first paint until a polygon shows.
const loadPolygonParts = memoisedImport(() => import('./polygonParts'));

export function CollisionPolygon2D({ node, children }: NodeComponentProps) {
  const { polygon, build_mode, one_way_collision } = node.properties as CollisionPolygon2DProperties;
  const { collisions: isShown } = useViewShow();
  const lazy = moduleOf(useLazyModuleState(loadPolygonParts, isShown));
  const parts = useMemo(
    () => lazy?.polygonParts({ polygon, build_mode, one_way_collision }) ?? null,
    [lazy, polygon, build_mode, one_way_collision]
  );
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
