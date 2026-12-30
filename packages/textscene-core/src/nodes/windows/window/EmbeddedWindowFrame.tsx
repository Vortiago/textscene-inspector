/**
 * One embedded window as its embedder draws it (`Viewport::_sub_window_update`,
 * `scene/main/viewport.cpp:342-401`): the border StyleBox, the title and the close icon unless the
 * window is borderless, then the window's own target over the rect its content scale gives.
 */
import { NO_MATERIAL } from '../../../resources/materials/canvasitemmaterial/kind';
import { useMemo } from 'react';
import * as THREE from 'three';
import type { SolveNode } from '../../../r3f/controls/native/solveTree';
import type { NativeTheme } from '../../../r3f/controls/native/nativeTheme';
import type { Rect2 } from '../../../godot/math/rect2';
import type { Vector2 } from '../../../godot/math/vector';
import { CanvasItemGroup, CanvasItemProvider } from '../../../r3f/components/CanvasItemGroup';
import { BuiltControlPixels } from '../../../r3f/components/LitCanvasItemPixels';
import { ControlQuad } from '../../../r3f/controls/native/controlQuad';
import { PositionedIcon } from '../../../r3f/controls/native/PositionedIcon';
import { StyleBoxQuad } from '../../../r3f/controls/native/StyleBoxQuad';
import { useNodeIcon, type IconView } from '../../../r3f/controls/native/useIconTexture';
import { TAB_BAR_ICONS, TAB_BAR_ICON_SIZE } from '../../../r3f/controls/native/themeIcons';
import { scaledIconSize } from '../../../r3f/controls/native/scaledSvgIcon';
import {
  canvasSubOrders,
  useCanvasItemState,
  wholeKeySlot,
  type CanvasSlot,
} from '../../../r3f/canvasItemState';
import { WHITE_MODULATE } from '../../../r3f/canvasItemModulate';
import { useTextureSamplerOver } from '../../../r3f/canvasItemTextureSampler';
import { CHAIN_START } from '../../../r3f/canvasItemPass/canvasItemPass';
import { useViewportRect } from '../../../r3f/contexts/ViewportRectContext';
import { useViewportTargetSlot } from '../../../resources/textures/viewporttexture/useViewportTextureSlot';
import { InitialPosition, centredWindowPosition } from '../../../godot/scene/window';
import { imageSize } from '../../../resources/formats/image/imagePixels';
import { closeIconOrigin } from './decoration';
import { requiredThemeItem } from '../../../r3f/controls/native/themeItems';
import { windowContentScale } from './contentScale';
import { WindowTitle } from './WindowTitle';
import type { WindowProperties } from './types';
import { windowFrameOf } from './windowFrame';
import { usePublishWindowFrame } from '../../../r3f/editRect/windowFrames';

interface EmbeddedWindowFrameProps {
  solveNode: SolveNode;
  /** The window's live path, which keys its target and its size. */
  path: string;
  /** Whether the window holds the embedder's focus, which picks `embedded_border`. */
  isFocused: boolean;
  /** The window's place in the stack, back to front (`canvas_item_set_draw_index`, `viewport.cpp:300`). */
  drawIndex: number;
  embedderSize: Vector2;
  theme: NativeTheme;
}

const WHITE = new THREE.Color(1, 1, 1);
const BLACK = new THREE.Color(0, 0, 0);

/**
 * The rect the window takes in its embedder. A centred window centres its loaded size, before its
 * Controls wrap it (`window.cpp:1555-1560`). The size is the window's, not its target's: an embedded
 * window keeps 1 pixel at least (`window.cpp:1208`), where its target floors at 2.
 */
function useWindowRect(solveNode: SolveNode, path: string, embedderSize: Vector2): Rect2 {
  const props = solveNode.node.properties as WindowProperties;
  const shown = useViewportRect(path) ?? props.size;
  const size = { x: Math.max(shown.x, 1), y: Math.max(shown.y, 1) };
  const position =
    props.initial_position === InitialPosition.ABSOLUTE
      ? props.position
      : centredWindowPosition(embedderSize, props.size);
  return { x: position.x, y: position.y, w: size.x, h: size.y };
}

export function EmbeddedWindowFrame({
  solveNode,
  path,
  isFocused,
  drawIndex,
  embedderSize,
  theme,
}: EmbeddedWindowFrameProps) {
  const props = solveNode.node.properties as WindowProperties;
  const rect = useWindowRect(solveNode, path, embedderSize);
  // The subwindow canvas item starts a chain: no modulate, z 0, and the draw index as its sequence.
  const { key } = useCanvasItemState({
    inherited: CHAIN_START,
    modulate: WHITE_MODULATE,
    selfModulate: WHITE_MODULATE,
    zIndex: 0,
    zAsRelative: true,
    material: NO_MATERIAL,
    // The viewport's default filter and repeat: the subwindow canvas item names neither.
    sampler: useTextureSamplerOver(undefined, undefined, CHAIN_START.sampler),
    lightMask: undefined,
    sequence: drawIndex,
  });
  const slots = canvasSubOrders(wholeKeySlot(key), ['title', 'close', 'bars', 'content'] as const);
  const { texture } = useViewportTargetSlot(path, null, 'plain');
  const scale = useMemo(
    () => windowContentScale({ x: rect.w, y: rect.h }, props.content_scale),
    [rect.w, rect.h, props.content_scale]
  );
  const { drawRect } = scale;
  const frame = useMemo(
    () => windowFrameOf({ x: rect.x, y: rect.y, w: rect.w, h: rect.h }, scale),
    [rect.x, rect.y, rect.w, rect.h, scale]
  );
  usePublishWindowFrame(path, frame);
  // `vr != r`: the target leaves part of the window, which `Color()` fills opaque black (`viewport.cpp:397-399`).
  const hasBars = drawRect.x !== 0 || drawRect.y !== 0 || drawRect.w !== rect.w || drawRect.h !== rect.h;

  return (
    // Every group here carries the key: three takes `groupOrder` from the nearest enclosing group.
    <group
      name={`${solveNode.node.type}:${solveNode.node.name}`}
      position={[rect.x, -rect.y, 0]}
      renderOrder={key}
    >
      <CanvasItemProvider value={key}>
        <BuiltControlPixels>
          {props.borderless ? null : (
            <WindowDecoration
              solveNode={solveNode}
              size={{ x: rect.w, y: rect.h }}
              isFocused={isFocused}
              theme={theme}
              borderKey={key}
              titleSlot={slots.title}
              closeKey={slots.close.key}
            />
          )}
          {hasBars ? (
            <ControlQuad
              width={rect.w}
              height={rect.h}
              color={BLACK}
              opacity={1}
              renderOrder={slots.bars.key}
            />
          ) : null}
          {texture ? (
            <CanvasItemGroup position={[drawRect.x, -drawRect.y, 0]}>
              <ControlQuad
                width={drawRect.w}
                height={drawRect.h}
                color={WHITE}
                opacity={1}
                map={texture}
                renderOrder={slots.content.key}
              />
            </CanvasItemGroup>
          ) : null}
        </BuiltControlPixels>
      </CanvasItemProvider>
    </group>
  );
}

interface WindowDecorationProps {
  solveNode: SolveNode;
  size: Vector2;
  isFocused: boolean;
  theme: NativeTheme;
  borderKey: number;
  titleSlot: CanvasSlot;
  closeKey: number;
}

/** The pixel size of a loaded icon, or the vendored icon's at the theme scale until it loads. */
function iconSize(icon: IconView | null, scale: number): Vector2 {
  if (icon?.size) return icon.size;
  const size = imageSize(icon?.texture.image);
  const vendored = scaledIconSize(TAB_BAR_ICON_SIZE, scale);
  return size ? { x: size.width, y: size.height } : { x: vendored, y: vendored };
}

function WindowDecoration({
  solveNode,
  size,
  isFocused,
  theme,
  borderKey,
  titleSlot,
  closeKey,
}: WindowDecorationProps) {
  const { styleBoxes, constants } = solveNode;
  const border = requiredThemeItem(styleBoxes, isFocused ? 'embedded_border' : 'embedded_unfocused_border');
  const offsets = {
    closeHOffset: requiredThemeItem(constants, 'close_h_offset'),
    closeVOffset: requiredThemeItem(constants, 'close_v_offset'),
  };
  // `close` and the TabBar's `close` are one default icon, `icons["close"]`.
  const closeTexture = useNodeIcon(solveNode.icons.close, TAB_BAR_ICONS.close);
  const closeSize = iconSize(closeTexture, theme.scale);
  const rect: Rect2 = { x: 0, y: 0, w: size.x, h: size.y };
  const closeOrigin = closeIconOrigin(size.x, offsets);

  return (
    <>
      <StyleBoxQuad styleBox={border} rect={rect} renderOrder={borderKey} />
      <WindowTitle
        solveNode={solveNode}
        width={size.x}
        border={border}
        closeHOffset={offsets.closeHOffset}
        slot={titleSlot}
      />
      <PositionedIcon
        rect={{ ...closeOrigin, w: closeSize.x, h: closeSize.y }}
        texture={closeTexture}
        color={WHITE}
        opacity={1}
        renderOrder={closeKey}
      />
    </>
  );
}
