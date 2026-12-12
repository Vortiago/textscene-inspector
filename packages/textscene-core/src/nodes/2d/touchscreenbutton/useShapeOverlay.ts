import { useMemo } from 'react';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import type { CanvasSurface } from '../../../r3f/canvasMesh/canvasSurface';
import { useNodeResource } from '../../../resources/reading';
import { SHAPE_2D } from '../../../resources/shapes/shape2d';
import { shapeSurfaces } from '../../physics/2d/collisionshape2d/shapeSurfaces';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../physics/shared/debugColor';
import type { TouchScreenButtonProperties } from './types';

/** The `shape` drawn after the texture, centred if `shape_centered` holds (touch_screen_button.cpp:157). */
export function useShapeOverlay(
  props: TouchScreenButtonProperties,
  drawsTexture: boolean,
  textureSize: { width: number; height: number } | undefined
): readonly CanvasSurface[] | undefined {
  const { collisions: showCollisions } = useViewShow();
  const shape = useNodeResource(props.shape, SHAPE_2D);
  const isShown = drawsTexture && showCollisions && props.shape_visible && shape.value !== null;
  const drawn = useMemo(
    () =>
      isShown ? shapeSurfaces([{ drawing: shape.value!, colour: DEFAULT_COLLISION_DEBUG_COLOR }]) : null,
    [isShown, shape.value]
  );
  useDisposeOnRelease(drawn);
  const centre = props.shape_centered && textureSize ? textureSize : { width: 0, height: 0 };
  const centreX = centre.width / 2;
  const centreY = centre.height / 2;
  return useMemo(() => {
    if (!drawn) return undefined;
    const position: [number, number, number] = [centreX, -centreY, 0];
    return drawn.surfaces.map((surface) => ({ ...surface, position }));
  }, [drawn, centreX, centreY]);
}
