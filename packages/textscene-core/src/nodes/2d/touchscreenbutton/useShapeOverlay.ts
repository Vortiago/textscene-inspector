import { useMemo } from 'react';
import { useViewShow } from '../../../r3f/viewShow/ViewShowContext';
import { useDisposeOnRelease } from '../../../r3f/useDisposeOnRelease';
import type { CanvasSurface } from '../../../r3f/canvasMesh/canvasSurface';
import { useNodeResource } from '../../../resources/reading';
import { SHAPE_2D } from '../../../resources/shapes/shape2d';
import { shapeSurfaces } from '../../physics/2d/collisionshape2d/shapeSurfaces';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../physics/shared/debugColor';
import type { TouchScreenButtonProperties } from './types';

const NO_SURFACES: readonly CanvasSurface[] = [];

/**
 * The surfaces of the button's `shape`, which it draws after its texture (`touch_screen_button.cpp:157-171`),
 * centred on a texture of `textureSize` when `shape_centered` holds.
 */
export function useShapeOverlay(
  props: TouchScreenButtonProperties,
  textureSize: { width: number; height: number } | undefined
): readonly CanvasSurface[] {
  const { collisions: showCollisions } = useViewShow();
  const shape = useNodeResource(props.shape, SHAPE_2D);
  const isShown = showCollisions && props.shape_visible && shape.value !== null;
  const drawn = useMemo(
    () =>
      isShown ? shapeSurfaces([{ drawing: shape.value!, colour: DEFAULT_COLLISION_DEBUG_COLOR }]) : null,
    [isShown, shape.value]
  );
  useDisposeOnRelease(drawn);
  const centreX = props.shape_centered && textureSize ? textureSize.width / 2 : 0;
  const centreY = props.shape_centered && textureSize ? textureSize.height / 2 : 0;
  return useMemo(() => {
    if (!drawn) return NO_SURFACES;
    const position: [number, number, number] = [centreX, -centreY, 0];
    return drawn.surfaces.map((surface) => ({ ...surface, position }));
  }, [drawn, centreX, centreY]);
}
