/**
 * `<LineEdit>`, the native painter: `normal` or `read_only` chrome unless `flat`, the glyphs of the text
 * `lineEditDisplayText` picks that end inside `ofs_max`, in its state's colour over its theme outline ring,
 * the active icon, and the caret while `caret_force_displayed`, since a static preview never focuses and
 * `_validate_caret_can_draw()`'s other branch never fires. It draws the selection a Control that builds it sets (`LineEditProperties.selection`), and no IME. `ControlCanvasWalker` owns `visible`, `children` and the transform.
 */
import { caretDrawWidthPx } from '../shared/caretWidth';
import { useMemo } from 'react';
import { useControlBidiOptions } from '../../../../r3f/controls/native/text/useControlBidiOptions';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { tintColor } from '../../../../r3f/controls/native/buttonBase';
import { useControlClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import { OutlinedTextRun, useTintedTextOutline } from '../../../../r3f/controls/native/text/OutlinedTextRun';
import { type TextLayoutResult } from '../../../../r3f/controls/native/text/textLayout';
import { getFontChainHeightPx } from '../../../../r3f/controls/native/text/fontMetrics';
import { resolveNodeFontMetrics } from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import { useItemLinearColor } from '../../../../r3f/canvasItemModulate';
import { useOwnerCanvas2DTexture } from '../../../../r3f/canvas2DTextureDecode';
import { useTexture2D } from '../../../../resources/useTexture2D';
import { useNodeReference } from '../../../../resources/reading';
import { lineEditDisplayText } from './displayText';
import { LINE_EDIT_CLEAR_ICON } from './icons';
import {
  lineEditTextTheme,
  layoutLineEditContent,
  lineEditCaretRect,
  lineEditDrawnLayout,
  lineEditRightIconSize,
  resolveLineEditStyleState,
  resolveLineEditTextState,
  LINE_EDIT_THEME_FONT_KEY,
  lineEditSelection,
  shapeLineEditText,
  lineEditClearIconSize,
} from './nativeSolver';
import type { LineEditProperties } from './types';
import { type Rgba } from '../../../../godot/math/math';
import { HorizontalAlignment } from '../../../../godot/math/alignment';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { LineEditExpandMode } from '../../../../godot/scene/gui';

/** `Color(1, 1, 1, !is_editable() ? .5*.9 : .9)`: `right_icon`'s draw-time tint (`line_edit.cpp:1443`), never the clear button's. */
function rightIconLocalColor(editable: boolean): Rgba {
  return { r: 1, g: 1, b: 1, a: editable ? 0.9 : 0.5 * 0.9 };
}

export function LineEdit({ solveNode, tint, rect, renderOrder, theme }: NativeControlComponentProps) {
  const props = painterView<LineEditProperties>(solveNode);
  const editable = props.editable ?? true;

  const styleState = resolveLineEditStyleState(editable);
  const baseStyleBox = requiredThemeItem(solveNode.styleBoxes, styleState);

  // Text: which string, which theme colour, shaped
  const { text, isPlaceholder } = lineEditDisplayText(props);
  const hasText = text.length > 0;
  const textState = resolveLineEditTextState(editable, isPlaceholder);
  const { fontSizePx, color: baseFontColor } = lineEditTextTheme(solveNode, props, textState);
  // `tint.own` is `self_modulate` folded onto the inherited `modulate`, raw sRGB. The chrome takes it as
  // `<StyleBoxQuad>`'s `color`, and each font, icon and caret colour multiplies it before its one
  // sRGB-to-linear conversion, as `Button` does.
  const tintedFontColor = useMemo(() => tintColor(baseFontColor, tint.own), [baseFontColor, tint.own]);
  const textOutline = useTintedTextOutline(solveNode, tint.own);

  // `lineSpacingPx: 0`, not the shared 3: `layout.heightPx` stands in for `shaped_text_get_size(text_rid).y`,
  // bare ascent plus descent, in the vertical centring. LineEdit sets no `line_spacing` (`lineEditMinimumSize`),
  // and a spacing of 3 lifts the text 1.5px, past the top of its clip rect. Read in the render body, not
  // the `useMemo` below, for the reason Label's Component.tsx gives.
  const fontMetrics = resolveNodeFontMetrics(solveNode, LINE_EDIT_THEME_FONT_KEY);
  const fontHeightPx = getFontChainHeightPx(fontMetrics, fontSizePx);
  const bidi = useControlBidiOptions(props, solveNode);
  const { drawControlChars } = props;
  const layout: TextLayoutResult | null = useMemo(
    () =>
      hasText ? shapeLineEditText(text, { drawControlChars }, { ...bidi, fontSizePx, fontMetrics }) : null,
    [hasText, text, fontSizePx, fontMetrics, drawControlChars, bidi]
  );

  // Icon: which one draws, its resolved size
  // Natural sizes come from `solveNode.textureSlots` (`lineEditTextureSlots`), not the loaded texture's
  // `.image`: the solver needs them before any texture loads. The content layout takes the icon width,
  // so the clip and pen offset see the width the text is laid out against.
  const rightIconNaturalSize = solveNode.textureSlots['right_icon'] ?? null;
  const clearIconNaturalSize = lineEditClearIconSize(solveNode, theme.scale);
  // `display_clear_icon = !using_placeholder && is_editable() && clear_button_enabled`
  // (line_edit.cpp:1289,1444) replaces `right_icon`: the two never draw together.
  const displayClearIcon = !isPlaceholder && editable && props.clearButtonEnabled === true;
  const activeIcon: 'clear' | 'right' | 'none' = displayClearIcon
    ? 'clear'
    : rightIconNaturalSize
      ? 'right'
      : 'none';
  const activeIconNaturalSize = activeIcon === 'clear' ? clearIconNaturalSize : rightIconNaturalSize;
  const iconExpandMode = props.iconExpandMode ?? LineEditExpandMode.EXPAND_MODE_ORIGINAL_SIZE;
  const rightIconScale = props.rightIconScale ?? 1;
  const iconSize = useMemo(
    () =>
      activeIconNaturalSize
        ? lineEditRightIconSize(
            activeIconNaturalSize,
            iconExpandMode,
            fontHeightPx,
            { x: rect.w, y: rect.h },
            rightIconScale
          )
        : { x: 0, y: 0 },
    [activeIconNaturalSize, iconExpandMode, fontHeightPx, rect.w, rect.h, rightIconScale]
  );
  const hasIcon = activeIcon !== 'none';

  // Content layout: the clip rect and the pen offset
  const content = useMemo(
    () =>
      layoutLineEditContent({
        rectSize: { x: rect.w, y: rect.h },
        styleMargin: baseStyleBox.contentMargin,
        alignment: props.alignment ?? HorizontalAlignment.HORIZONTAL_ALIGNMENT_LEFT,
        textWidthPx: layout?.widthPx ?? 0,
        textHeightPx: layout?.heightPx ?? 0,
        hasIcon,
        iconWidthPx: iconSize.x,
        rtl: solveNode.rtl,
      }),
    [rect.w, rect.h, baseStyleBox.contentMargin, props.alignment, layout, hasIcon, iconSize.x, solveNode.rtl]
  );

  // Godot sets no clip on the text: the draw loop drops each glyph that ends past `ofs_max`
  // (`line_edit.cpp:1512-1545`), so the ink and the outline ring may reach past the margin. Only the
  // clip an enclosing ScrollContainer sets applies.
  const clippingPlanes = useControlClipPlanes();
  const drawnLayout: TextLayoutResult | null = useMemo(
    () => layout && lineEditDrawnLayout(layout, content.textOffset.x, content.ofsMaxPx),
    [layout, content.textOffset.x, content.ofsMaxPx]
  );

  const fieldSelection = props.selection;
  // The rect comes from the whole layout, so it reaches `ofs_max` where a glyph it covers is dropped.
  const selection = useMemo(() => {
    if (!layout || !fieldSelection) return null;
    const {
      rect: selectionRect,
      selected,
      unselected,
    } = lineEditSelection(layout, fieldSelection, content.textOffset.x, content.ofsMaxPx);
    return {
      rect: selectionRect,
      selected: lineEditDrawnLayout(selected, content.textOffset.x, content.ofsMaxPx),
      unselected: lineEditDrawnLayout(unselected, content.textOffset.x, content.ofsMaxPx),
    };
  }, [layout, fieldSelection, content.textOffset.x, content.ofsMaxPx]);
  const selectionColor = requiredThemeItem(solveNode.colors, 'selection_color');
  const tintedSelectionColor = useMemo(() => tintColor(selectionColor, tint.own), [selectionColor, tint.own]);
  const selectionLinearColor = useItemLinearColor(tintedSelectionColor);
  const selectedFontColor = requiredThemeItem(solveNode.colors, 'font_selected_color');
  const tintedSelectedFontColor = useMemo(
    () => tintColor(selectedFontColor, tint.own),
    [selectedFontColor, tint.own]
  );

  // Both hooks run in a fixed order and each shows nothing on an absent input (`useNodeIcon`).
  // `right_icon` loads in its own scope and is retagged `NoColorSpace` for the 2D canvas
  // (`useOwnerCanvas2DTexture`). `useNodeIcon` prefers a themed `"clear"` and applies the same tag.
  const scope = solveNode.resources;
  const { texture: rightIconRawTexture } = useTexture2D(useNodeReference(props.rightIcon, scope));
  const rightIconTexture = useOwnerCanvas2DTexture(rightIconRawTexture);
  const clearIconTexture = useNodeIcon(solveNode.icons['clear'], LINE_EDIT_CLEAR_ICON);
  const activeIconTexture =
    activeIcon === 'clear' ? clearIconTexture : activeIcon === 'right' ? rightIconTexture : null;

  const iconLocalColor: Rgba =
    activeIcon === 'clear'
      ? requiredThemeItem(solveNode.colors, 'clear_button_color')
      : rightIconLocalColor(editable);
  const tintedIconColor = useMemo(() => tintColor(iconLocalColor, tint.own), [iconLocalColor, tint.own]);
  const iconLinearColor = useItemLinearColor(tintedIconColor);
  // Point2(width - icon.width - margin_right, height/2 - icon.height/2) (line_edit.cpp:1457), where
  // `height/2` is an integer division. RTL puts the x at the left margin (line_edit.cpp:1458-1460).
  const iconPos = {
    x: solveNode.rtl
      ? baseStyleBox.contentMargin.left
      : rect.w - iconSize.x - baseStyleBox.contentMargin.right,
    y: Math.trunc(rect.h / 2) - iconSize.y / 2,
  };

  // Caret: only while caret_force_displayed
  const caretWidthPx = caretDrawWidthPx(solveNode.constants, theme.scale);
  const caretColor = requiredThemeItem(solveNode.colors, 'caret_color');
  const tintedCaretColor = useMemo(() => tintColor(caretColor, tint.own), [caretColor, tint.own]);
  const caretLinearColor = useItemLinearColor(tintedCaretColor);
  const caretRect = useMemo(
    () =>
      props.caretForceDisplayed === true
        ? lineEditCaretRect({
            rectSize: { x: rect.w, y: rect.h },
            styleMargin: baseStyleBox.contentMargin,
            alignment: props.alignment ?? HorizontalAlignment.HORIZONTAL_ALIGNMENT_LEFT,
            fontHeightPx,
            isPlaceholder,
            textPenX: content.textOffset.x,
            rightIconRawWidthPx: rightIconNaturalSize?.x ?? 0,
            ofsMaxPx: content.ofsMaxPx,
            caretWidthPx,
            rtl: solveNode.rtl,
          })
        : null,
    [
      props.caretForceDisplayed,
      rect.w,
      rect.h,
      baseStyleBox.contentMargin,
      props.alignment,
      fontHeightPx,
      isPlaceholder,
      content.textOffset.x,
      content.ofsMaxPx,
      rightIconNaturalSize,
      caretWidthPx,
      solveNode.rtl,
    ]
  );

  return (
    <CanvasItemGroup>
      {!props.flat && (
        <StyleBoxQuad styleBox={baseStyleBox} color={tint.own} rect={rect} renderOrder={renderOrder} />
      )}
      {selection?.rect && (
        <CanvasItemGroup position={[selection.rect.x, -content.textOffset.y, 0]}>
          <ControlQuad
            width={selection.rect.w}
            height={layout?.heightPx ?? 0}
            color={selectionLinearColor}
            opacity={tintedSelectionColor.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
      {drawnLayout && (
        <CanvasItemGroup position={[content.textOffset.x, -content.textOffset.y, 0]}>
          <OutlinedTextRun
            layout={selection ? selection.unselected : drawnLayout}
            fontSizePx={fontSizePx}
            tint={tintedFontColor}
            outline={textOutline}
            clippingPlanes={clippingPlanes}
            renderOrder={renderOrder}
            penSum="fromItemPosition"
          />
          {selection && (
            <OutlinedTextRun
              layout={selection.selected}
              fontSizePx={fontSizePx}
              tint={tintedSelectedFontColor}
              outline={textOutline}
              clippingPlanes={clippingPlanes}
              renderOrder={renderOrder}
              penSum="fromItemPosition"
            />
          )}
        </CanvasItemGroup>
      )}
      {hasIcon && activeIconTexture && iconSize.x > 0 && iconSize.y > 0 && (
        <PositionedIcon
          rect={{ x: iconPos.x, y: iconPos.y, w: iconSize.x, h: iconSize.y }}
          texture={activeIconTexture}
          color={iconLinearColor}
          opacity={tintedIconColor.a}
          renderOrder={renderOrder}
          canvasKey={renderOrder}
        />
      )}
      {caretRect && (
        <CanvasItemGroup position={[caretRect.x, -caretRect.y, 0]}>
          <ControlQuad
            width={caretRect.w}
            height={caretRect.h}
            color={caretLinearColor}
            opacity={tintedCaretColor.a}
            renderOrder={renderOrder}
          />
        </CanvasItemGroup>
      )}
    </CanvasItemGroup>
  );
}
