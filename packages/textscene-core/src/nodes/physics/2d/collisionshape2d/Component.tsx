import { useMemo } from 'react';
import type { CollisionShape2DProperties } from './types';
import { COLLISION_SHAPE_2D_ONE_WAY_LINE_WIDTH } from '../../../../godot/scene/oneWayArrow';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { useNodeResource } from '../../../../resources/reading';
import { SHAPE_2D } from '../../../../resources/shapes/shape2d';
import { useAnimatedValue } from '../../../../r3f/contexts/AnimatedValueContext';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { oneWayArrow } from '../shared/oneWayArrow';
import { ShapePartsNode } from '../../../../r3f/shapeDrawing/ShapePartsNode';
import { drawColour, oneWayArrowColour } from './debugDraw';

const ONE_WAY_ARROW = oneWayArrow(COLLISION_SHAPE_2D_ONE_WAY_LINE_WIDTH);

export function CollisionShape2D({ node, children }: NodeComponentProps) {
  const properties = node.properties as CollisionShape2DProperties;
  const { collisions: showCollisions } = useViewShow();

  const shape = useNodeResource(properties.shape, SHAPE_2D);
  const debugColour = properties.debugColor ?? DEFAULT_COLLISION_DEBUG_COLOR;
  const animatedDisabled = useAnimatedValue('disabled', ([value]) => value !== 0);
  const isDisabled = animatedDisabled ?? properties.disabled === true;
  const isOneWay = properties.oneWayCollision === true;
  const parts = useMemo(() => {
    if (!showCollisions || !shape.value) return null;
    const shapePart = { drawing: shape.value, colour: drawColour(debugColour, isDisabled) };
    if (!isOneWay) return [shapePart];
    return [shapePart, { drawing: ONE_WAY_ARROW, colour: oneWayArrowColour(debugColour, isDisabled) }];
  }, [showCollisions, shape.value, debugColour, isDisabled, isOneWay]);

  return (
    <ShapePartsNode node={node} parts={parts}>
      {children}
    </ShapePartsNode>
  );
}
