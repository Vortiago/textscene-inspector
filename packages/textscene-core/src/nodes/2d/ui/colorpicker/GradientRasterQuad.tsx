import { useMemo } from 'react';
import type { Rgba } from '../../../../godot/math/math';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { multiplyModulate, useItemLinearColor, type OwnPixelTint } from '../../../../r3f/canvasItemModulate';
import { useOwnerCanvas2DTexture } from '../../../../r3f/canvas2DTextureDecode';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { rasterizeGradientTexture2D } from '../../../../resources/textures/gradienttexture2d/build';
import type { GradientRaster } from './gradientRaster';

const WHITE: Rgba = { r: 1, g: 1, b: 1, a: 1 };

interface GradientRasterQuadProps {
  raster: GradientRaster;
  width: number;
  height: number;
  tint: OwnPixelTint;
  textureTint?: Rgba;
  renderOrder: number;
}

/** `draw_texture_rect` of `raster`, sampled with the item's own filter and repeat. */
export function GradientRasterQuad({
  raster: { texture, gradient },
  width,
  height,
  tint,
  textureTint = WHITE,
  renderOrder,
}: GradientRasterQuadProps) {
  const image = useMemo(() => rasterizeGradientTexture2D(texture, gradient), [texture, gradient]);
  useDisposeOnRelease(image);
  const sampled = useOwnerCanvas2DTexture(image);
  const drawn = useMemo(() => multiplyModulate(tint.own, textureTint), [tint.own, textureTint]);
  const color = useItemLinearColor(drawn);
  return (
    <ControlQuad
      width={width}
      height={height}
      color={color}
      opacity={drawn.a}
      map={sampled}
      renderOrder={renderOrder}
    />
  );
}
