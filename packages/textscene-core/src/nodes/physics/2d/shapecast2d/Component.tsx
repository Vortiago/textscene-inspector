import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useNodeResource } from '../../../../resources/reading';
import { castColour } from '../shared/castColour';
import { ShapePartsNode } from '../../../../r3f/shapeDrawing/ShapePartsNode';
import { useShowsEditorDrawing } from '../shared/useShowsEditorDrawing';
import { sweptParts } from './sweptParts';
import { MEASURED_SHAPE_2D } from '../../../../resources/shapes/shape2d';
import type { ShapeCast2DProperties } from './types';

export function ShapeCast2D({ node, children }: NodeComponentProps) {
  const { shape, enabled, target_position: target } = node.properties as ShapeCast2DProperties;
  const isShown = useShowsEditorDrawing();
  const { value: swept } = useNodeResource(isShown ? shape : undefined, MEASURED_SHAPE_2D);
  const parts = useMemo(
    () => swept && sweptParts(swept, target, castColour(enabled)),
    [swept, target, enabled]
  );
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
