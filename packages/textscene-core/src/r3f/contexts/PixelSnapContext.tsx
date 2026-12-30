import { createContext, useContext, useMemo, type ReactNode } from 'react';
import {
  projectSnaps2DTransformsToPixel,
  projectSnaps2DVerticesToPixel,
} from '../../parser/projectSettingsParser.js';
import type { Transform2DColumns } from '../../godot/math/transform2d.js';
import { snappedCanvasOrigin } from '../../godot/rendering/pixelSnap.js';
import type { Vector2 } from '../../godot/math/vector.js';
import { useProjectSettings } from './ProjectSettingsContext.js';
import { useViewportSize } from './ViewportSizeContext.js';

interface PixelSnaps {
  readonly transforms: boolean;
  readonly vertices: boolean;
  /** `Viewport.size`, before the cap of its target. */
  readonly viewportSize: Vector2;
}

/** The enclosing viewport node's own snaps, or null in the editor's scene root. */
const PixelSnapContext = createContext<PixelSnaps | null>(null);
PixelSnapContext.displayName = 'PixelSnapContext';

export function PixelSnapProvider({
  transforms,
  vertices,
  viewportSize,
  children,
}: PixelSnaps & { children: ReactNode }) {
  const snaps = useMemo(() => ({ transforms, vertices, viewportSize }), [transforms, vertices, viewportSize]);
  return <PixelSnapContext.Provider value={snaps}>{children}</PixelSnapContext.Provider>;
}

/** `Viewport::is_snap_2d_transforms_to_pixel_enabled` of the viewport a node renders in. */
export function useSnaps2DTransformsToPixel(): boolean {
  const own = useContext(PixelSnapContext);
  const { settings } = useProjectSettings();
  return own?.transforms ?? projectSnaps2DTransformsToPixel(settings);
}

/**
 * `Viewport::is_snap_2d_vertices_to_pixel_enabled` of the viewport a node renders in.
 *
 * @canonical Whether the viewport snaps 2D vertices to pixels
 */
export function useSnaps2DVerticesToPixel(): boolean {
  const own = useContext(PixelSnapContext);
  const { settings } = useProjectSettings();
  return own?.vertices ?? projectSnaps2DVerticesToPixel(settings);
}

/** `transform` with its origin snapped as a canvas transform of the enclosing viewport. */
export function useSnappedCanvasTransform(transform: Transform2DColumns): Transform2DColumns {
  const own = useContext(PixelSnapContext);
  const projectSize = useViewportSize();
  const snaps = useSnaps2DTransformsToPixel();
  const { x: width, y: height } = own?.viewportSize ?? projectSize;
  return useMemo(() => {
    if (!snaps) return transform;
    return {
      ...transform,
      tx: snappedCanvasOrigin(transform.tx, width),
      ty: snappedCanvasOrigin(transform.ty, height),
    };
  }, [snaps, transform, width, height]);
}
