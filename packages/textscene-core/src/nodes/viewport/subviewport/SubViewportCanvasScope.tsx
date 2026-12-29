/**
 * The viewport defaults a SubViewport gives its canvas items: the filter and repeat that a
 * PARENT_NODE item with no ancestor to defer to resolves to. The root viewport takes the project's
 * (`editor_node.cpp:451-460`), and a SubViewport its own properties (`viewport.cpp:3974-4017`).
 */
import { useMemo, type ReactNode } from 'react';
import { ViewportSamplerProvider } from '../../../r3f/canvasItemTextureSampler';
import type { Vector2 } from '../../../godot/math/vector';
import { PixelSnapProvider } from '../../../r3f/contexts/PixelSnapContext';
import { CanvasCullMaskProvider } from '../../../r3f/canvasItemState';
import { CHAIN_START_PARENT, CanvasParentProvider } from '../../../r3f/canvasItemPass/inheritedCanvasState';
import { viewportCanvasItemTextureDefaults } from '../../../godot/scene/viewport';
import type { SubViewportProperties } from './types';

interface SubViewportCanvasScopeProps {
  properties: Pick<
    SubViewportProperties,
    | 'canvas_item_default_texture_filter'
    | 'canvas_item_default_texture_repeat'
    | 'canvas_cull_mask'
    | 'snap_2d_transforms_to_pixel'
    | 'snap_2d_vertices_to_pixel'
  >;
  /** `Viewport.size`, in pixels of its target. */
  size: Vector2;
  children: ReactNode;
}

export function SubViewportCanvasScope({ properties, size, children }: SubViewportCanvasScopeProps) {
  const { canvas_item_default_texture_filter: filter, canvas_item_default_texture_repeat: repeat } =
    properties;
  const defaults = useMemo(() => viewportCanvasItemTextureDefaults(filter, repeat), [filter, repeat]);
  // A chain starts too: a SubViewport is no CanvasItem, so nothing above it is an ancestor to defer to.
  return (
    <ViewportSamplerProvider value={defaults}>
      <CanvasCullMaskProvider value={properties.canvas_cull_mask}>
        <PixelSnapProvider
          transforms={properties.snap_2d_transforms_to_pixel}
          vertices={properties.snap_2d_vertices_to_pixel}
          viewportSize={size}
        >
          <CanvasParentProvider value={CHAIN_START_PARENT}>{children}</CanvasParentProvider>
        </PixelSnapProvider>
      </CanvasCullMaskProvider>
    </ViewportSamplerProvider>
  );
}
