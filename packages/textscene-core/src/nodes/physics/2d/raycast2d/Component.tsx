import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { arrowDrawing } from '../../../../resources/shapes/shape2d/drawings';
import { castColour } from '../shared/castColour';
import type { Cast2DProperties } from '../shared/parseCast2D';
import { ShapePartsNode } from '../../../../r3f/shapeDrawing/ShapePartsNode';
import { useShowsEditorDrawing } from '../shared/useShowsEditorDrawing';

export function RayCast2D({ node, children }: NodeComponentProps) {
  const { enabled, target_position: target } = node.properties as Cast2DProperties;
  const isShown = useShowsEditorDrawing();
  const parts = useMemo(
    () => (isShown ? [{ drawing: arrowDrawing(target), colour: castColour(enabled) }] : null),
    [isShown, target, enabled]
  );
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
