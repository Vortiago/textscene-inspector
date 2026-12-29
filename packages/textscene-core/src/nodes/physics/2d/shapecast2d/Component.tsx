import { useMemo } from 'react';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useNodeResource } from '../../../../resources/reading';
import { SHAPE_2D } from '../../../../resources/shapes/shape2d';
import { SHAPE_2D_RECT } from '../../../../resources/shapes/shape2d/rects';
import { castColour } from '../shared/castColour';
import { ShapePartsNode } from '../shared/ShapePartsNode';
import { useShowsEditorDrawing } from '../shared/useShowsEditorDrawing';
import { sweptParts } from './sweptParts';
import type { ShapeCast2DProperties } from './types';

export function ShapeCast2D({ node, children }: NodeComponentProps) {
  const { shape, enabled, target_position: target } = node.properties as ShapeCast2DProperties;
  const { value: drawing } = useNodeResource(shape, SHAPE_2D);
  const { value: rect } = useNodeResource(shape, SHAPE_2D_RECT);
  const isShown = useShowsEditorDrawing();
  const parts = useMemo(
    () => (isShown && drawing && rect ? sweptParts({ drawing, rect }, target, castColour(enabled)) : null),
    [isShown, drawing, rect, target, enabled]
  );
  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
