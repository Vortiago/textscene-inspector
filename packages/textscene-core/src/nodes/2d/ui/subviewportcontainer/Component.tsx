/**
 * `<SubViewportContainer>`: the native painter for `SubViewportContainer` (ADR-0033). Godot draws
 * every `SubViewport` child, stacked in tree order and sized from `stretch`. Each sub-viewport kind
 * publishes a `ViewportTextureEntry` whose `texture` a `<ControlQuad>` samples with no CPU round trip.
 */
import { useEffect, useMemo } from 'react';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import {
  NO_PIECE_SLOTS,
  type NativeControlComponentProps,
} from '../../../../r3f/controls/ControlComponentRegistry.js';
import { painterView, type SolveNode } from '../../../../r3f/controls/native/solveTree.js';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad.js';
import { ControlFallback } from '../../../../r3f/controls/native/ControlFallback.js';
import type { Rect2 } from '../../../../godot/math/rect2.js';
import { useViewportTargetSlot } from '../../../../resources/textures/viewporttexture/useViewportTextureSlot.js';
import { useRegisterViewportRect } from '../../../../r3f/contexts/ViewportRectContext.js';
import { joinPath } from '../../../../utils/nodePath.js';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext.js';
import * as logger from '@textscene/utils/logger';
import type { TscnNode, TscnExternalResource, TscnInternalResource } from '../../../../parser/types.js';
import { isSubViewport } from '../../../../r3f/viewportRender/viewportBoundary.js';
import type { SubViewportProperties } from '../../../viewport/subviewport/types.js';
import { viewportSize } from '../../../viewport/subviewport/targetSize.js';
import type { SubViewportContainerProperties } from './types.js';
import { WHOLE_CANVAS_PAINT } from '../../../../r3f/canvasItemPass/canvasItemPaint.js';
import { NO_PROJECT_FONTS } from '../../../../resources/fonts/font/projectFonts.js';
import { canvasPieceSlot, type CanvasSlot } from '../../../../r3f/canvasItemState';
import { useCanvasColorSpace } from '../../../../r3f/canvasColorSpace';
import { CHAIN_START_INHERITANCE } from '../../../../r3f/canvasItemPass/inheritedCanvasState';
import { useWatchedSettledFonts } from '../../../../r3f/controls/native/text/useSettledFont';

const NO_CHILD_RECTS: ReadonlyMap<string, Rect2> = new Map();

interface ViewportSurfaceNativeProps {
  viewport: TscnNode;
  path: string;
  containerRect: Rect2;
  stretch: boolean;
  shrink: number;
  /** This viewport's piece of the container's slot, in tree order. */
  slot: CanvasSlot;
  theme: NativeControlComponentProps['theme'];
  readStyleBoxes: SolveNode['readStyleBoxes'];
  measureText: NativeControlComponentProps['measureText'];
  externalResources: readonly TscnExternalResource[];
  internalResources: readonly TscnInternalResource[];
  /**
   * The container's painter tint, shared by every nested viewport's quad. `draw_texture_rect` passes
   * no colour, and the rendering server applies `modulate`/`self_modulate`
   * (`RenderingServer::canvas_item_set_modulate`/`_self_modulate`) as for any CanvasItem.
   */
  tint: NativeControlComponentProps['tint'];
  /**
   * The container's `is_layout_rtl()`, passed to the viewport's Controls: the climb skips a
   * `SubViewport` (`control.cpp:3584-3598`), so they inherit from this container.
   */
  rtl: boolean;
  /** The container's `_get_locale()`, which the viewport's root carries as every Control does. */
  locale: string;
}

/**
 * One nested `SubViewport`'s surface: a quad sampling its texture, or the fallback outline. The
 * sub-viewport's own pass draws its Controls into that texture (`subviewport_container.cpp:134-144`).
 */
function ViewportSurfaceNative({
  viewport,
  path,
  containerRect,
  stretch,
  shrink,
  slot,
  theme,
  measureText,
  readStyleBoxes,
  externalResources,
  internalResources,
  tint,
  rtl,
  locale,
}: ViewportSurfaceNativeProps) {
  const { size: authoredSize } = viewport.properties as SubViewportProperties;

  // `SubViewportContainer::recalc_force_viewport_sizes` (`:94`) is `set_size_force(get_size() /
  // shrink)` into a `Size2i`, and `Vector2::operator Vector2i` (`vector2.cpp:213`) truncates. The raw
  // rect is divided, not a pre-rounded width, or the truncation happens one step too late.
  const forcedSize = useMemo(
    () =>
      stretch ? { x: Math.trunc(containerRect.w / shrink), y: Math.trunc(containerRect.h / shrink) } : null,
    [stretch, containerRect.w, containerRect.h, shrink]
  );

  // The return leg of ADR-0033's seam. With `stretch` off Godot returns early (`:83-85`), so nothing
  // is published and the sub-viewport keeps its authored size.
  const registerViewportRect = useRegisterViewportRect();
  useEffect(() => {
    if (!forcedSize) return undefined;
    return registerViewportRect(path, forcedSize);
  }, [registerViewportRect, path, forcedSize]);

  // By path, since a nested `<SubViewport>` names no ref. A dependency cycle
  // (`ViewportPassRegistryContext.tsx`) reports `cyclic: true` and draws `<ControlFallback>`'s outline,
  // the same "content unavailable" fact. `warnAs` is `null`: the pass driver logs the cycle once.
  // The view of the canvas this container draws in: a linear canvas samples the decoding one.
  const { viewportTextureView } = useCanvasColorSpace();
  const { texture, cyclic } = useViewportTargetSlot(path, null, viewportTextureView);

  // The quad is Godot's viewport size, not the capped render target: it stretches whatever pixels the
  // target holds over the same rect.
  const { x: viewportWidth, y: viewportHeight } = viewportSize(authoredSize, forcedSize);

  const viewportRect: Rect2 = useMemo(
    () => ({ x: 0, y: 0, w: viewportWidth, h: viewportHeight }),
    [viewportWidth, viewportHeight]
  );

  const settledFonts = useWatchedSettledFonts();
  const fallbackSolveNode = useMemo<SolveNode>(
    () => ({
      path,
      node: viewport,
      children: [],
      // A SubViewport draws into its own render target, so no ancestor canvas item reaches in.
      skippedTransform: null,
      inheritance: CHAIN_START_INHERITANCE,
      // A SubViewport draws into its own target, so this root orders nothing
      // against the enclosing canvas: it starts a fresh range.
      paint: WHOLE_CANVAS_PAINT,
      // The SubViewport itself, not a scene node the outliner can hide.
      hidden: false,
      // A Viewport is neither a CanvasItem nor a CanvasLayer, so the `parent_visible_in_tree` climb
      // runs past it and answers `true` (`canvas_item.cpp:330-350`). An ancestor Control's
      // `visible = false` never reaches inside.
      parentVisibleInTree: true,
      // A Viewport is neither a Control nor a Window, so it states no layout direction: the climb
      // passes through it to this container (`control.cpp:3584-3598`).
      rtl,
      locale,
      styleBoxes: {},
      textureSize: null,
      textureSlots: {},
      // This synthetic root stands in for the SubViewport, not a Control `buildSolveTree.ts` walked,
      // so it carries no theme, as that walker gives a themeless root.
      fontOverrides: {},
      labelSettings: null,
      labelSettingsFont: null,
      themeChain: [],
      projectFonts: NO_PROJECT_FONTS,
      readStyleBoxes,
      settledFonts,
      colors: {},
      constants: {},
      icons: {},
      // The scope this container itself was resolved in: the SubViewport is a
      // child of this node, so its refs name the same pools.
      resources: { externalResources, internalResources },
    }),
    [path, viewport, rtl, locale, externalResources, internalResources, readStyleBoxes, settledFonts]
  );

  // With `stretch` on, the viewport draws over the container's whole rect (`:142`). With it off, it
  // draws at its own size (`:144`).
  const scaleX = stretch ? containerRect.w / viewportWidth : 1;
  const scaleY = stretch ? containerRect.h / viewportHeight : 1;

  return (
    <CanvasItemGroup scale={[scaleX, scaleY, 1]}>
      {cyclic ? (
        <ControlFallback
          solveNode={fallbackSolveNode}
          rect={viewportRect}
          renderOrder={slot.key}
          slot={slot}
          // The cycle branch renders no subtree, so the fallback's chrome takes its own slot.
          chromeSlot={slot}
          layerSlot={slot}
          pieceSlots={NO_PIECE_SLOTS}
          theme={theme}
          // Threaded for the contract; the outline is a diagnostic and
          // deliberately draws in its own colour, untinted.
          tint={tint}
          childTint={tint}
          // A SubViewport is never the root window, so it keeps
          // `Viewport::snap_controls_to_pixels`' own `= true` initialiser
          // (`scene/main/viewport.h`) whatever the project setting says.
          snapToPixels
          measureText={measureText}
          childRects={NO_CHILD_RECTS}
          meta={undefined}
        />
      ) : texture ? (
        <ControlQuad
          width={viewportWidth}
          height={viewportHeight}
          // Measured in Godot 4.6.3: 0.8 grey reads 204, 102 under
          // `self_modulate` 0.5 and 51 with an ancestor `modulate` 0.5 on top, a plain multiply.
          color={tint.color}
          opacity={tint.opacity}
          map={texture}
          renderOrder={slot.key}
        />
      ) : null}
    </CanvasItemGroup>
  );
}

export function SubViewportContainer({
  solveNode,
  tint,
  rect,
  slot,
  theme,
  measureText,
}: NativeControlComponentProps) {
  const props = painterView<SubViewportContainerProperties>(solveNode);
  const stretch = props.stretch ?? false;
  const shrink = Math.max(1, props.stretch_shrink ?? 1);
  // The node's own scope, not the ambient provider's: a SubViewportContainer
  // that arrived through an instanced sub-scene names ids from that scene.
  const { externalResources, internalResources } = solveNode.resources;

  // Raw live children: `solveNode.children` is the Control-only solve forest, and `buildSolveTree`
  // skips a viewport boundary.
  const viewports = solveNode.node.children.filter((child) => isSubViewport(child.type));
  const livePath = useNodePath();
  useEffect(() => {
    if (livePath !== null) return;
    logger.warn(
      `[SubViewportContainer] ${solveNode.path}: no NodePathProvider above it, so it draws no viewport`
    );
  }, [livePath, solveNode.path]);
  // The solve path is no fallback: in a Window's or a SubViewport's walk it names no published target.
  if (livePath === null) return null;

  return (
    <>
      {viewports.map((viewport, index) => (
        <ViewportSurfaceNative
          key={viewport.name}
          viewport={viewport}
          readStyleBoxes={solveNode.readStyleBoxes}
          path={joinPath(livePath, viewport.name)}
          containerRect={rect}
          stretch={stretch}
          shrink={shrink}
          tint={tint}
          // Each successive viewport draws on top of the last, in tree order (`subviewport_container.cpp:134-145`).
          slot={canvasPieceSlot(slot, index, viewports.length)}
          theme={theme}
          measureText={measureText}
          externalResources={externalResources}
          internalResources={internalResources}
          rtl={solveNode.rtl}
          locale={solveNode.locale}
        />
      ))}
    </>
  );
}
