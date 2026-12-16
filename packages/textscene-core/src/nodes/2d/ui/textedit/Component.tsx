/**
 * `<TextEdit>`: the native (WebGL canvas) painter, a still frame of `_notification(NOTIFICATION_DRAW)`
 * (`text_edit.cpp:904-1942`) from line 0, column 0 (scrolling is inert, see nativeSolver.ts), with no
 * selection, brace match, word highlight, search box or IME. The minimap draws at scroll 0. `<CodeEdit>` renders
 * `<TextEditBody>` with its gutters. Visibility, children and transform are the walker's job.
 */

import { useMemo, type ReactNode } from 'react';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { ControlClipProvider, useWorldClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import { useNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { multiplyModulate, useItemLinearColorOf } from '../../../../r3f/canvasItemModulate';
import { ScrollBarChrome } from '../shared/ScrollChrome';
import { TextEditMinimap } from './TextEditMinimap';
import { textEditMinimapLines } from './minimap';
import { TextRun } from '../../../../r3f/controls/native/text/TextRun';
import { soloLineLayout } from '../../../../r3f/controls/native/text/textLayout';
import { useControlBidiOptions } from '../../../../r3f/controls/native/text/useControlBidiOptions';
import { resolveNodeFontMetrics } from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import { useSubOrExtResource } from '../../../../resources/useSubOrExtResource';
import { decodeCodeHighlighter } from '../../../../resources/styles/codehighlighter/decode';
import { shapedLineHeightPx } from '../../../../r3f/controls/native/text/lineExtent';
import {
  resolveLineColors,
  type CodeHighlighterColorSpan,
} from '../../../../resources/styles/codehighlighter/highlight';
import {
  textEditCaretRect,
  textEditWrapIndentPx,
  textEditFirstIndentRow,
  textEditRowBandTopPx,
  textEditRowTextTopPx,
  resolveTextEditStyleState,
  textEditTextTheme,
  textEditDrawnLines,
  layoutTextEditDrawBand,
  textEditCurrentLineXPx,
  textEditRowOriginXPx,
  textEditRowStartIndices,
  textEditRowColorRuns,
  textEditDrawnGlyphs,
  textEditColorRunLine,
  textEditGlyphColorAt,
  textEditGlyphLineIndex,
  textEditTabStopsPx,
  TEXT_EDIT_THEME_FONT_KEY,
  textEditCapSpanAlpha,
  textEditLineSpacingPx,
  textEditWrapOffsetPx,
} from './nativeSolver';
import { useTextEditRows } from './useTextEditRows';
import { canvasSubOrder } from '../../../../r3f/canvasItemState';
import { caretDrawWidthPx } from '../shared/caretWidth';
import { internalScrollBarBoxes } from '../shared/scrollBarBoxes';
import type { TextEditRows } from './rows';
import { scaledIconSize } from '../../../../r3f/controls/native/scaledSvgIcon';
import { TEXT_EDIT_GLYPH_ICONS } from '../../../../r3f/controls/native/themeIcons';
import type { TextEditProperties } from './types';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import {
  TEXT_EDIT_DEFAULT_TAB_SIZE,
  TEXT_EDIT_DEFAULT_MINIMAP_WIDTH_PX,
} from '../../../../godot/scene/textEdit';

/** `text_edit_tab.svg`/`text_edit_space.svg`'s authored size. The default theme rasterises both at the theme scale. */
const GLYPH_ICON_AUTHORED_SIZE_PX = 8;

/** The stand-in row for a buffer line with no shaped rows: an empty line measures no indent. */
const EMPTY_ROW = { text: '', glyphs: [], widthPx: 0, paragraphIndex: 0, ascentPx: 0, descentPx: 0 };

interface TextEditBodyProps extends NativeControlComponentProps {
  /**
   * Drawn between the panel StyleBox and the row loop, in `_draw_guidelines`'s slot
   * (`text_edit.cpp:1319-1322`), a virtual only `CodeEdit` overrides. It is a prop
   * because the order of panel, underlay, current-line band and text matters.
   */
  underlay?: ReactNode;
  /**
   * `gutters_width + gutter_padding` combined: `CodeEdit`'s gutters, and 0 for a bare
   * `TextEdit`, whose gutters no `.tscn` populates. `textEditWrapWidthPx` says why the
   * two terms never pass apart.
   */
  gutterBandWidthPx?: number;
  /** `CodeEdit.indent_size`, forwarded to `TextEdit::set_tab_size` (`code_edit.cpp:908-920`). Absent for a bare `TextEdit`, which has no `.tscn` property for it (`textEditTabStopsPx`). */
  tabSize?: number;
  /** The rows a wrapping painter already solved, so the buffer shapes once. Absent: solved here. */
  rows?: TextEditRows;
}

export function TextEditBody({
  solveNode,
  tint,
  childTint,
  rect,
  renderOrder,
  slot,
  theme,
  snapToPixels,
  gutterBandWidthPx = 0,
  tabSize,
  underlay,
  rows: solvedRows,
}: TextEditBodyProps) {
  const props = painterView<TextEditProperties>(solveNode);
  const toItemLinear = useItemLinearColorOf();
  const glyphIconPx = scaledIconSize(GLYPH_ICON_AUTHORED_SIZE_PX, theme.scale);
  const state = resolveTextEditStyleState(props.editable);
  const styleBox = requiredThemeItem(solveNode.styleBoxes, state);

  // `_using_placeholder` swaps the buffer for `placeholder_text` and its colour whatever `editable` says (`:1350-1352`).
  const { lines, isPlaceholder } = useMemo(
    () => textEditDrawnLines(props.text, props.placeholderText),
    [props.text, props.placeholderText]
  );
  const { fontSizePx, color: baseFontColor } = textEditTextTheme(
    solveNode,
    props,
    isPlaceholder ? 'placeholder' : state
  );

  const fontMetrics = resolveNodeFontMetrics(solveNode, TEXT_EDIT_THEME_FONT_KEY);
  // The highlighter's plain colour is the theme `font_color` whatever `editable` says (`syntax_highlighter.cpp:421`).
  const highlighterFontColor = textEditTextTheme(solveNode, props, 'normal').color;
  const lineSpacingPx = textEditLineSpacingPx(solveNode);
  const currentLineColor = requiredThemeItem(solveNode.colors, 'current_line_color');
  const caretColor = requiredThemeItem(solveNode.colors, 'caret_color');

  // The step-in reads line 0 of the buffer, which is empty while a placeholder draws (`:1480-1483`).
  const indentsWrappedRows = props.indentWrappedLines && !isPlaceholder;
  const tabStopsPx = useMemo(
    () => textEditTabStopsPx(tabSize, fontMetrics, fontSizePx),
    [tabSize, fontMetrics, fontSizePx]
  );
  const bidi = useControlBidiOptions(props, solveNode);
  const scrollBarBoxes = internalScrollBarBoxes(solveNode);
  const { lineLayouts, wrapWidthPx, rowHeightPx, scrollBars } = useTextEditRows(
    {
      lines,
      isPlaceholder,
      size: { x: rect.w, y: rect.h },
      margins: styleBox.contentMargin,
      lineSpacingPx,
      gutterBandWidthPx,
      minimapWidthPx: props.minimapWidth ?? TEXT_EDIT_DEFAULT_MINIMAP_WIDTH_PX,
      drawMinimap: props.minimapDraw,
      wrapOffsetPx: textEditWrapOffsetPx(solveNode),
      scrollPastEndOfFile: props.scrollPastEndOfFile === true,
      fitContentHeight: props.fitContentHeight === true,
      rtl: solveNode.rtl,
      shape: {
        fontSizePx,
        fontMetrics,
        wrapMode: props.wrapMode,
        autowrapMode: props.autowrapMode,
        tabStopsPx,
        preserveControl: props.drawControlChars,
        indentWrappedLines: props.indentWrappedLines,
        bidi,
      },
      scrollBarBoxes,
    },
    solvedRows
  );

  // `minimap_draw`/`minimap_width` narrow the text band, and the minimap draws in the strip they
  // free. The scroll bars draw over the band and take no part of it (`:941-944`).
  const band = layoutTextEditDrawBand(
    rect.w,
    styleBox,
    gutterBandWidthPx,
    props.minimapWidth ?? TEXT_EDIT_DEFAULT_MINIMAP_WIDTH_PX,
    props.minimapDraw,
    rowHeightPx
  );

  // `syntax_highlighter` resolves in this node's scope, never `useSceneResources()`. Only a
  // `CodeHighlighter` decodes: anything else leaves `highlighter` null, and lines paint at `font_color`.
  // A placeholder paints at its own colour: the colour map of the empty buffer line is empty (`:1346-1352`).
  const highlighterResource = useSubOrExtResource(props.syntaxHighlighter, solveNode.resources)?.resource;
  const highlighter = useMemo(
    () =>
      highlighterResource?.type === 'CodeHighlighter'
        ? decodeCodeHighlighter(highlighterResource.data)
        : null,
    [highlighterResource]
  );
  // Threaded line by line: one open region (an unterminated string or comment)
  // carries into the next line (`highlight.ts`).
  const lineColorSpans = useMemo<(readonly CodeHighlighterColorSpan[])[] | null>(() => {
    if (!highlighter || isPlaceholder) return null;
    let region = -1;
    return lines.map((lineText) => {
      const { spans, regionAtLineEnd } = resolveLineColors(
        lineText,
        highlighter,
        highlighterFontColor,
        region
      );
      region = regionAtLineEnd;
      return props.editable === false ? textEditCapSpanAlpha(spans, baseFontColor.a) : spans;
    });
  }, [highlighter, isPlaceholder, lines, highlighterFontColor, baseFontColor.a, props.editable]);

  const minimapInput = useMemo(() => {
    if (!props.minimapDraw) return null;
    return {
      ...textEditMinimapLines(lines, lineLayouts, lineColorSpans, isPlaceholder),
      sizeWidthPx: rect.w,
      xMarginEndPx: band.xMarginEndPx,
      widthPx: props.minimapWidth ?? TEXT_EDIT_DEFAULT_MINIMAP_WIDTH_PX,
      rtl: solveNode.rtl,
      controlHeightPx: scrollBars.controlHeightPx,
      rowHeightPx,
      wrapWidthPx,
      tabSize: tabSize ?? TEXT_EDIT_DEFAULT_TAB_SIZE,
      indentWrappedLines: props.indentWrappedLines === true,
      highlightCurrentLine: props.highlightCurrentLine === true,
      editable: props.editable !== false,
      // The buffer's colour, not the placeholder's (`:1194`).
      fontColor: textEditTextTheme(solveNode, props, state).color,
      caretColor,
      currentLineColor,
    };
  }, [
    props,
    solveNode,
    state,
    lines,
    lineLayouts,
    lineColorSpans,
    isPlaceholder,
    rect.w,
    band.xMarginEndPx,
    scrollBars.controlHeightPx,
    rowHeightPx,
    wrapWidthPx,
    tabSize,
    currentLineColor,
    caretColor,
  ]);

  // `tint.own` (raw sRGB, `self_modulate` folded onto `modulate`) tints the box alone
  // (`text_edit.cpp:915,949`). Everything else is drawn on the child item `text_ci` or by a child
  // scroll bar (`:9284-9292`), so it takes `childTint`, before its one sRGB-to-linear conversion.
  const tintedCurrentLineColor = useMemo(
    () => multiplyModulate(childTint.own, currentLineColor),
    [childTint.own, currentLineColor]
  );
  const tintedCaretColor = useMemo(
    () => multiplyModulate(childTint.own, caretColor),
    [childTint.own, caretColor]
  );

  // `text_edit.cpp:1376-1378,1626`: every row starts below the stylebox's top
  // margin, and its text centres in the band that follows.
  const textHeightPx = rowHeightPx - lineSpacingPx;
  const rowBandTopPx = (row: number) =>
    textEditRowBandTopPx(row, rowHeightPx, styleBox.contentMargin.top, lineSpacingPx);
  // `draw_caret` clears for an unfocused node (`:926-927`), then takes
  // `caret_draw_when_editable_disabled` while `!editable` (`:945-947`): the only caret in a
  // frame without focus. Caret 0 rests at line 0, column 0, which a `.tscn` cannot move.
  const caretRect = textEditCaretRect(
    props.editable !== false,
    props.caretDrawWhenEditableDisabled === true,
    band.xMarginBeginPx,
    rowBandTopPx(0),
    rowHeightPx,
    textHeightPx,
    caretDrawWidthPx(solveNode.constants, theme.scale)
  );

  // `text_ci` clips to the whole node rect (`:932-936`), not the content rect as LineEdit does.
  // Local, not `rect`: `useWorldClipPlanes` composes it with the anchor's world matrix, so a
  // rect carrying the control's offset clips the text at twice that offset.
  const ownRect = useMemo(() => ({ x: 0, y: 0, w: rect.w, h: rect.h }), [rect.w, rect.h]);
  const { anchorRef, clippingPlanes, clip } = useWorldClipPlanes(ownRect);

  // Godot's `yofs`/`xofs` (`text_edit.cpp:1711-1718`) use a `line_ascent` the row model does
  // not carry, so each icon centres in its row band. A tab icon sits at its pen x and a space
  // icon centres on its advance, both as in Godot.
  const tabIcon = useNodeIcon(
    props.drawTabs ? solveNode.icons.tab : undefined,
    props.drawTabs ? TEXT_EDIT_GLYPH_ICONS.tab : null
  );
  const spaceIcon = useNodeIcon(
    props.drawSpaces ? solveNode.icons.space : undefined,
    props.drawSpaces ? TEXT_EDIT_GLYPH_ICONS.space : null
  );

  return (
    <CanvasItemGroup ref={anchorRef}>
      <StyleBoxQuad styleBox={styleBox} color={tint.own} rect={rect} renderOrder={renderOrder} />
      {/* Everything between the box and the scroll bars draws on `text_ci`, which clips to the node
          rect (`text_edit.cpp:932-936`). The box draws on the node's own item, and the bars are children. */}
      <ControlClipProvider value={clip}>
        {minimapInput && (
          <TextEditMinimap input={minimapInput} tint={childTint.own} renderOrder={renderOrder} />
        )}
        {underlay}
        {props.highlightCurrentLine && (
          <CanvasItemGroup
            position={[textEditCurrentLineXPx(band.xMarginEndPx, rect.w, solveNode.rtl), -rowBandTopPx(0), 0]}
          >
            <ControlQuad
              width={band.xMarginEndPx}
              height={rowHeightPx}
              color={toItemLinear(tintedCurrentLineColor)}
              opacity={tintedCurrentLineColor.a}
              renderOrder={renderOrder}
            />
          </CanvasItemGroup>
        )}
        {lineLayouts.map(({ layout, startRow }, lineIndex) => {
          const lineText = lines[lineIndex] ?? '';
          const spans = lineColorSpans?.[lineIndex];
          // Computed whenever the wrap indent or the highlighter's spans need it.
          const rowStartIndices =
            spans || indentsWrappedRows ? textEditRowStartIndices(lineText, layout.lines) : undefined;
          const wrapIndentPx = indentsWrappedRows
            ? textEditWrapIndentPx(layout.lines[0] ?? EMPTY_ROW, lineText, wrapWidthPx)
            : 0;
          const firstIndentRow = indentsWrappedRows
            ? textEditFirstIndentRow(lineText, rowStartIndices ?? [0])
            : 0;
          return layout.lines.map((line, rowInLine) => {
            const row = startRow + rowInLine;
            const rowTopPx = textEditRowTextTopPx(rowBandTopPx(row), rowHeightPx, shapedLineHeightPx(line));
            const rowStartIndex = rowStartIndices?.[rowInLine] ?? 0;
            const rowOriginXPx = textEditRowOriginXPx(
              band.xMarginBeginPx,
              rect.w,
              line.widthPx,
              solveNode.rtl,
              rowInLine > firstIndentRow ? wrapIndentPx : 0
            );
            // Godot drops each glyph that crosses a margin and stops walking at the end one (`:1724-1738`).
            const drawn = textEditDrawnGlyphs(
              line.glyphs,
              rowOriginXPx,
              band.xMarginBeginPx,
              band.xMarginEndPx
            );
            const runs = textEditRowColorRuns(line.glyphs, rowStartIndex, spans, baseFontColor, drawn);
            return (
              <CanvasItemGroup key={`${lineIndex}-${rowInLine}`} position={[rowOriginXPx, -rowTopPx, 0]}>
                {runs.map((run, runIndex) => (
                  <TextRun
                    key={runIndex}
                    layout={soloLineLayout(textEditColorRunLine(run, line), layout)}
                    fontSizePx={fontSizePx}
                    tint={multiplyModulate(childTint.own, run.color)}
                    clippingPlanes={clippingPlanes}
                    renderOrder={renderOrder}
                  />
                ))}
                {(props.drawTabs || props.drawSpaces) &&
                  line.glyphs.map((glyph, glyphIndex) => {
                    // The icons draw before the margin test, but only for a glyph the walk reaches.
                    if (glyphIndex >= drawn.length) return null;
                    const isTabIcon = props.drawTabs && glyph.char === '\t';
                    if (!isTabIcon && !(props.drawSpaces && glyph.char === ' ')) return null;
                    // The per-glyph highlighted colour tints its icon, not a
                    // fixed font_color (text_edit.cpp:1674,1714).
                    const iconColor = multiplyModulate(
                      childTint.own,
                      textEditGlyphColorAt(
                        spans,
                        textEditGlyphLineIndex(glyph, rowStartIndex, glyphIndex),
                        baseFontColor
                      )
                    );
                    const icon = isTabIcon ? tabIcon : spaceIcon;
                    const w = icon?.size?.x ?? glyphIconPx;
                    const h = icon?.size?.y ?? glyphIconPx;
                    const x = isTabIcon ? glyph.x : glyph.x + (glyph.advance - w) / 2;
                    return (
                      <PositionedIcon
                        key={glyphIndex}
                        rect={{ x, y: (rowHeightPx - h) / 2, w, h }}
                        texture={icon}
                        color={toItemLinear(iconColor)}
                        opacity={iconColor.a}
                        renderOrder={renderOrder}
                      />
                    );
                  })}
              </CanvasItemGroup>
            );
          });
        })}
        {/* The caret draws after its row's glyphs (`text_edit.cpp:1764`). A text run tied on one key
          can sort after it, so the caret takes a piece of the slot, below the scroll bars. */}
        {caretRect && (
          <CanvasItemGroup position={[caretRect.x, -caretRect.y, 0]}>
            <ControlQuad
              width={caretRect.w}
              height={caretRect.h}
              color={toItemLinear(tintedCaretColor)}
              opacity={tintedCaretColor.a}
              renderOrder={canvasSubOrder(slot).key}
            />
          </CanvasItemGroup>
        )}
      </ControlClipProvider>
      <ScrollBarChrome
        bar={scrollBars.horizontal}
        boxes={scrollBarBoxes.horizontal}
        color={childTint.own}
        chromeSlot={slot}
        snapToPixels={snapToPixels}
      />
      <ScrollBarChrome
        bar={scrollBars.vertical}
        boxes={scrollBarBoxes.vertical}
        color={childTint.own}
        chromeSlot={slot}
        snapToPixels={snapToPixels}
      />
    </CanvasItemGroup>
  );
}

export function TextEdit(props: NativeControlComponentProps) {
  return <TextEditBody {...props} />;
}
