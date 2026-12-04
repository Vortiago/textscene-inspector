import { useMemo } from 'react';
import type { CollisionShape2DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { CanvasItem2D } from '../../../../r3f/components/CanvasItem2D';
import { useNodeResource } from '../../../../resources/reading';
import { SHAPE_2D } from '../../../../resources/shapes/shape2d';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { drawColour, ONE_WAY_ARROW, oneWayArrowColour } from './debugDraw';
import { ShapePixels2D } from './ShapePixels2D';

export function CollisionShape2D({ node, children }: NodeComponentProps) {
  const properties = node.properties as CollisionShape2DProperties;
  const { collisions: showCollisions } = useViewShow();

  const shape = useNodeResource(properties.shape, SHAPE_2D);
  const debugColour = properties.debugColor ?? DEFAULT_COLLISION_DEBUG_COLOR;
  const isDisabled = properties.disabled === true;
  const isOneWay = properties.oneWayCollision === true;
  const parts = useMemo(() => {
    if (!shape.value) return [];
    const shapePart = { drawing: shape.value, colour: drawColour(debugColour, isDisabled) };
    if (!isOneWay) return [shapePart];
    return [shapePart, { drawing: ONE_WAY_ARROW, colour: oneWayArrowColour(debugColour, isDisabled) }];
  }, [shape.value, debugColour, isDisabled, isOneWay]);

  const isDrawn = showCollisions && parts.length > 0;
  return (
    <CanvasItem2D
      node={node}
      props={properties}
      isDrawn={isDrawn}
      body={(drawn) => isDrawn && <ShapePixels2D parts={parts} drawn={drawn} />}
    >
      {children}
    </CanvasItem2D>
  );
}
