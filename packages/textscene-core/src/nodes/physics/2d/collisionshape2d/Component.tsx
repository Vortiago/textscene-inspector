import { useMemo } from 'react';
import type { CollisionShape2DProperties } from './types';
import type { NodeComponentProps } from '../../../../r3f/NodeComponentRegistry';
import { CanvasMeshBody } from '../../../../r3f/canvasMesh/CanvasMeshBody';
import {
  useCanvasMeshTexture,
  type CanvasMeshTextureSlot,
} from '../../../../r3f/canvasMesh/useCanvasMeshTexture';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { useNodeResource } from '../../../../resources/reading';
import { SHAPE_2D } from '../../../../resources/shapes/shape2d';
import { useViewShow } from '../../../../r3f/viewShow/ViewShowContext';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';
import { drawColour, ONE_WAY_ARROW, oneWayArrowColour } from './debugDraw';
import { shapeSurfaces } from './shapeSurfaces';

const NO_TEXTURE: CanvasMeshTextureSlot = { reference: null };

export function CollisionShape2D({ node, children }: NodeComponentProps) {
  const properties = node.properties as CollisionShape2DProperties;
  const { collisions: showCollisions } = useViewShow();

  const shape = useNodeResource(properties.shape, SHAPE_2D);
  const debugColour = properties.debugColor ?? DEFAULT_COLLISION_DEBUG_COLOR;
  const isDisabled = properties.disabled === true;
  const isOneWay = properties.oneWayCollision === true;
  const drawn = useMemo(() => {
    if (!showCollisions || !shape.value) return null;
    const shapePart = { drawing: shape.value, colour: drawColour(debugColour, isDisabled) };
    if (!isOneWay) return shapeSurfaces([shapePart]);
    const arrow = { drawing: ONE_WAY_ARROW, colour: oneWayArrowColour(debugColour, isDisabled) };
    return shapeSurfaces([shapePart, arrow]);
  }, [showCollisions, shape.value, debugColour, isDisabled, isOneWay]);
  useDisposeOnRelease(drawn);
  const texture = useCanvasMeshTexture(properties, NO_TEXTURE);

  return (
    <CanvasMeshBody
      node={node}
      props={properties}
      texture={texture}
      withoutTexture="white"
      surfaces={drawn?.surfaces ?? null}
    >
      {children}
    </CanvasMeshBody>
  );
}
