import { useCallback, useMemo } from 'react';
import type { ImageSize } from '../../../resources/formats/image/imagePixels';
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
  drawsTexture: boolean
): (size: ImageSize | undefined) => readonly CanvasSurface[] | undefined {
  const { collisions: showCollisions } = useViewShow();
  const shape = useNodeResource(props.shape, SHAPE_2D);
  const isShown = drawsTexture && showCollisions && props.shape_visible && shape.value !== null;
  const drawn = useMemo(
    () =>
      isShown ? shapeSurfaces([{ drawing: shape.value!, colour: DEFAULT_COLLISION_DEBUG_COLOR }]) : null,
    [isShown, shape.value]
  );
  useDisposeOnRelease(drawn);
  return useCallback(
    (size: ImageSize | undefined) => {
      if (!drawn) return undefined;
      const position: [number, number, number] =
        props.shape_centered && size ? [size.width / 2, -size.height / 2, 0] : [0, 0, 0];
      return drawn.surfaces.map((surface) => ({ ...surface, position }));
    },
    [drawn, props.shape_centered]
  );
}
