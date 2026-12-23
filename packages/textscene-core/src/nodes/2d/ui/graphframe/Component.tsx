/**
 * `<GraphFrame>`, the native (WebGL canvas) painter for `GraphFrame::_notification(NOTIFICATION_DRAW)`
 * (`scene/gui/graph_frame.cpp:93-143`) in source order: body panel, titlebar, resizer. The title is an
 * internal Label (`../graphelement/graphTitlebar.ts`).
 * The walker's `tint` composes with each base colour in sRGB, as in `PanelChrome`, and
 * `ControlCanvasWalker` owns `visible`, `children` and the transform.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { useMemo } from 'react';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import {
  isStyleBoxFlat,
  isStyleBoxTexture,
  type ResolvedStyleBox,
} from '../../../../r3f/controls/native/parseStyleBox';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import { multiplyModulate, useItemLinearColor } from '../../../../r3f/canvasItemModulate';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { titlebarAndBodyRects, titlebarBandHeightChannel } from '../graphelement/graphTitlebar';
import { RESIZER_SE_ICON, RESIZER_SE_ICON_SIZE } from '../graphelement/graphIcons';
import { scaledIconSizeOf } from '../../../../r3f/controls/native/scaledSvgIcon';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import type { GraphFrameProperties } from './types';
import { graphElementStyles } from '../graphelement/graphElementStyles';
import { lightened } from '../../../../godot/math/color';
import { GRAPH_FRAME_DEFAULT_TINT } from '../../../../godot/scene/graphFrame.js';
import type { Rgba } from '../../../../godot/math/math';

/** The body box, null where `draw_style_box` gets no box. */
function bodyPanel(
  panel: ResolvedStyleBox,
  tintColor: Rgba | null,
  isSelected: boolean
): ResolvedStyleBox | null {
  // `graph_frame.cpp:113-127`
  if (tintColor && isStyleBoxTexture(panel)) {
    return { ...panel, texture: { ...panel.texture, modulateColor: tintColor } };
  }
  if (!isStyleBoxFlat(panel)) return null;
  if (!tintColor) return panel;
  const borderColor = isSelected ? panel.borderColor : lightened(tintColor, 0.3);
  return { ...panel, bgColor: tintColor, borderColor };
}

export function GraphFrame({ solveNode, tint, rect, theme, renderOrder, meta }: NativeControlComponentProps) {
  const props = painterView<GraphFrameProperties>(solveNode);
  const selected = props.selected === true;
  const styles = graphElementStyles(solveNode);
  const tintColor = props.tintColorEnabled === true ? (props.tintColor ?? GRAPH_FRAME_DEFAULT_TINT) : null;
  const panelStyle = bodyPanel(selected ? styles.panelSelected : styles.panel, tintColor, selected);
  const titlebarStyle = styles.titlebar;

  const { titlebar, body: bodyRect } = titlebarAndBodyRects(rect, titlebarBandHeightChannel.open(meta) ?? 0);

  // `resizable && !autoshrink_enabled` (graph_frame.cpp:133, and `get_cursor_shape` at `:84`):
  // `autoshrink_enabled` defaults true, so `resizable = true` alone shows no handle.
  const showResizer = props.resizable === true && props.autoshrinkEnabled === false;
  const resizerTexture = useNodeIcon(
    showResizer ? solveNode.icons.resizer : undefined,
    showResizer ? RESIZER_SE_ICON : null
  );
  const resizerSize = resizerTexture?.size ?? scaledIconSizeOf(RESIZER_SE_ICON_SIZE, theme.scale);
  const resizerCombined = useMemo(
    () => multiplyModulate(tint.own, requiredThemeItem(solveNode.colors, 'resizer_color')),
    [tint.own, solveNode.colors]
  );
  const resizerColor = useItemLinearColor(resizerCombined);

  return (
    <>
      {/* `StyleBoxQuad` consumes only the size of the rect it is given (its own
          doc), so a box drawn at an offset inside this control needs that
          offset from the group around it. */}
      {panelStyle && (
        <CanvasItemGroup position={[bodyRect.x, -bodyRect.y, 0]}>
          <StyleBoxQuad styleBox={panelStyle} color={tint.own} rect={bodyRect} renderOrder={renderOrder} />
        </CanvasItemGroup>
      )}
      <StyleBoxQuad styleBox={titlebarStyle} color={tint.own} rect={titlebar} renderOrder={renderOrder} />

      {resizerTexture && (
        <PositionedIcon
          rect={{
            x: rect.w - resizerSize.x,
            y: rect.h - resizerSize.y,
            w: resizerSize.x,
            h: resizerSize.y,
          }}
          texture={resizerTexture}
          color={resizerColor}
          opacity={resizerCombined.a}
          renderOrder={renderOrder}
          canvasKey={renderOrder}
        />
      )}
    </>
  );
}
