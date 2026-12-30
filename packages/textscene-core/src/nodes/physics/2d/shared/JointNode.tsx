import { useMemo, type ReactNode } from 'react';
import type { TscnNode } from '../../../../parser/types';
import type { Node2DProperties } from '../../../base/node2d/types';
import type { ShapePart } from '../../../../r3f/shapeDrawing/shapeLayers';
import { ShapePartsNode } from '../../../../r3f/shapeDrawing/ShapePartsNode';
import { useShowsEditorDrawing } from './useShowsEditorDrawing';

export function JointNode<Properties extends Node2DProperties>({
  node,
  partsOf,
  children,
}: {
  node: TscnNode;
  /** A stable function: it keys the memo of the parts. */
  partsOf: (properties: Properties) => ShapePart[];
  children?: ReactNode;
}) {
  const properties = node.properties as Properties;
  const isShown = useShowsEditorDrawing();
  const parts = useMemo(() => (isShown ? partsOf(properties) : null), [isShown, partsOf, properties]);
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
