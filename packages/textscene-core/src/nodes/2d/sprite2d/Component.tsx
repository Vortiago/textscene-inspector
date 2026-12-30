/**
 * Draws a Sprite2D: a canvas mesh whose one surface is a quad sized to the texture's pixels
 * (1 px = 1 world unit). The region and frame math is shared with Sprite3D in `r3f/spriteFrame`.
 * Flipping stays here: 2D mirrors by mesh scale, which flips the texture too, as in Godot, where 3D
 * negates the UV.
 */

import { useByValue } from '../../../r3f/hooks/useByValue';
import { sameData } from '../../../utils/sameData';
import { useCallback, useMemo, useRef } from 'react';
import type { NodeComponentProps } from '../../../r3f/NodeComponentRegistry';
import { frameSizePx, frameUvWindow } from '../../../r3f/spriteFrame';
import { useNodeReference } from '../../../resources/reading';
import type { ImageSize } from '../../../resources/formats/image/imagePixels';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { useAnimatedValue } from '../../../r3f/contexts/AnimatedValueContext';
import { CanvasMeshBody } from '../../../r3f/canvasMesh/CanvasMeshBody';
import {
  useCanvasMeshTexture,
  type LoadedCanvasMeshTexture,
} from '../../../r3f/canvasMesh/useCanvasMeshTexture';
import { useSpriteQuad } from '../../../r3f/canvasMesh/spriteQuad';
import type { CanvasSurface } from '../../../r3f/canvasMesh/canvasSurface';
import type { Sprite2DProperties } from './types';
import { usePublishEditRect } from '../../../r3f/editRect/editRects';
import { pixelSnappedRect, sprite2DEditRect } from './editRect';
import { useDrawnSpritePlacement } from '../../../r3f/hooks/useDrawnSpritePlacement';
import { sprite2DRectRegion } from './rectRegion';
import { useSnaps2DTransformsToPixel } from '../../../r3f/contexts/PixelSnapContext';

interface Sprite2DProps extends NodeComponentProps {
  /** Texture2D::draw at the origin, as opposed to Sprite2D's frame (touch_screen_button.cpp:153). */
  drawWholeTexture?: boolean;
  /** Surfaces the sprite's canvas item draws after its texture, as a TouchScreenButton draws its shape. */
  drawsAfter?: (size: ImageSize | undefined) => readonly CanvasSurface[] | undefined;
}

export function Sprite2D({ node, drawWholeTexture, drawsAfter, children }: Sprite2DProps) {
  const props = node.properties as Sprite2DProperties;

  // An active AnimationPlayer can drive the sheet `frame` (ADR-0016), and `null`
  // means none does. The registry carries a numeric tuple (ADR-0017), here a 1-tuple.
  const pushedFrame = useAnimatedValue('frame', (v) => v[0] ?? null);
  const animatedFrame = useAcceptedFrame(pushedFrame, props.hframes * props.vframes);

  // A driven `frame` overrides the authored `frame` and any authored
  // `frame_coords` (in Godot the two are the same value), so the animation wins.
  // With `texture_repeat` Disabled, an overrunning `region_rect` stretches its edge texels,
  // where Sprite3D tiles.
  const frameProps = useByValue(
    {
      region_enabled: props.region_enabled,
      region_rect: props.region_rect,
      hframes: props.hframes,
      vframes: props.vframes,
      frame: animatedFrame ?? props.frame,
      frame_coords: animatedFrame === null ? props.frame_coords : undefined,
    },
    sameData
  );
  const redraw = useByValue([frameProps, props.centered, props.offset, props.flip_h, props.flip_v], sameData);
  const windowOf = useCallback(
    ({ source, size, isUncut }: LoadedCanvasMeshTexture) => {
      return frameUvWindow(source ?? undefined, frameProps, isUncut ? size : undefined);
    },
    [frameProps]
  );
  const scope = useSceneResources();
  const texture = useCanvasMeshTexture(props, {
    reference: useNodeReference(props.texture, scope),
    windowOf: drawWholeTexture ? undefined : windowOf,
    spriteFrame: drawWholeTexture ? undefined : frameProps,
    redraw,
  });
  const frameSize = useMemo(() => frameSizePx(texture.size, props), [texture.size, props]);
  const placed = useDrawnSpritePlacement(props, frameSize);
  const quad = useSpriteQuad(placed, frameSize);
  const surfaces = useMemo(() => {
    const after = drawsAfter?.(texture.size);
    return after ? [...quad, ...after] : quad;
  }, [quad, drawsAfter, texture.size]);
  const editRect = sprite2DEditRect(props.texture ? texture.size : undefined, props);
  usePublishEditRect(useSnaps2DTransformsToPixel() ? pixelSnappedRect(editRect) : editRect);
  const shaderRegion = useMemo(() => {
    if (!texture.size) return undefined;
    return drawWholeTexture
      ? { wholeTexture: texture.size }
      : sprite2DRectRegion(framedProps(placed, animatedFrame), texture.size);
  }, [placed, animatedFrame, texture.size, drawWholeTexture]);

  return (
    <CanvasMeshBody
      node={node}
      props={props}
      texture={texture}
      withoutTexture="nothing"
      surfaces={surfaces}
      shaderRegion={shaderRegion}
    >
      {children}
    </CanvasMeshBody>
  );
}

/** The last pushed frame that is on a sheet of `count` frames, or null while none is pushed. */
// sprite_2d.cpp:296
function useAcceptedFrame(pushed: number | null, count: number): number | null {
  const accepted = useRef<number | null>(null);
  if (pushed === null || (pushed >= 0 && pushed < count)) accepted.current = pushed;
  return accepted.current;
}

/** The sprite's properties with a driven `frame` in place of the authored `frame` and `frame_coords`. */
function framedProps(props: Sprite2DProperties, animatedFrame: number | null): Sprite2DProperties {
  return animatedFrame !== null ? { ...props, frame: animatedFrame, frame_coords: undefined } : props;
}
