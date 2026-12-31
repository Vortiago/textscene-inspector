import { useMemo } from 'react';
import { useSnaps2DTransformsToPixel } from '../contexts/PixelSnapContext';
import { pixelSnappedPlacement, type SpritePlacement } from '../spriteFrame';

/**
 * `props` as a sprite draws a frame of that size: its rect snaps where the viewport's transforms do.
 *
 * @canonical The placement a 2D sprite draws with
 */
export function useDrawnSpritePlacement<P extends SpritePlacement>(
  props: P,
  { width, height }: { width: number; height: number }
): P {
  const snaps = useSnaps2DTransformsToPixel();
  return useMemo(
    () => (snaps ? pixelSnappedPlacement(props, width, height) : props),
    [snaps, props, width, height]
  );
}
