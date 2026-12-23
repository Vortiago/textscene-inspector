/**
 * `<Label>`, the native (WebGL canvas) painter for Label, drawing through the
 * text engine (`native/text/textLayout.ts` and `TextRun.tsx`).
 */
import { useMemo } from 'react';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { multiplyModulate } from '../../../../r3f/canvasItemModulate';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { mayDrawStyleBox, StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { useControlClipPlanes, useWorldClipPlanes } from '../../../../r3f/controls/native/controlClipping';
import {
  clampAutowrapMode,
  soloLineLayout,
  wrapParagraphs,
  type TextLayoutResult,
} from '../../../../r3f/controls/native/text/textLayout';
import { overrunFlagsForBehavior } from '../../../../r3f/controls/native/text/textOverrun';
import { OutlineRingRun, textLayerRenderOrder } from '../../../../r3f/controls/native/text/OutlinedTextRun';
import { TextRun, type TextRunProps } from '../../../../r3f/controls/native/text/TextRun';
import {
  labelEffectiveTextTheme,
  labelFontState,
  labelParagraphs,
  labelShapingWidthPx,
  labelStyleBox,
  labelTextTheme,
  labelUnwrappedShape,
  layoutLabelLines,
  lineAtPens,
  windowWrappedLabel,
  NO_HIDDEN_PARAGRAPH_LINES,
  labelFontHeightPx,
  type LabelLinePlacement,
  type LineTrim,
  type WrappedLabelWindow,
} from './nativeSolver';
import { HorizontalAlignment } from '../../../../godot/math/alignment';
import { applyVisibleCharsReveal } from '../shared/visibleChars';
import { labelEffectLayers, labelFillLayer, type LabelEffectLayer } from './effectLayers';
import type { LabelProperties } from './types';
import {
  AutowrapMode,
  VisibleCharactersBehavior,
  JustificationFlag,
  DEFAULT_JUSTIFICATION_FLAGS,
} from '../../../../godot/text/textServerEnums';

/**
 * The per-line `TextLayoutResult`s, memoised with their placements. `TextRun`
 * rebuilds its geometry whenever its `layout` identity changes, so building these
 * inline would re-mesh each line on each render.
 */
function useSoloLineLayouts(placements: LabelLinePlacement[], layout: TextLayoutResult): TextLayoutResult[] {
  return useMemo(
    () => placements.map((placement) => soloLineLayout(placement.line, layout)),
    [placements, layout]
  );
}

type LineLayerProps = Pick<TextRunProps, 'layout' | 'fontSizePx' | 'clippingPlanes' | 'renderOrder'> & {
  layer: LabelEffectLayer;
  /** The top of the line. */
  lineYPx: number;
};

/** One layer of one line. A ring strokes on the canvas painter, the others draw on that of the font. */
function LineLayer({ layer, lineYPx, ...run }: LineLayerProps) {
  return (
    <CanvasItemGroup position={[layer.offset.x, -(lineYPx + layer.offset.y), 0]}>
      {layer.kind === 'ring' ? (
        <OutlineRingRun {...run} tint={layer.color} sizePx={layer.ringSizePx} penSum="atGlyphX" />
      ) : (
        <TextRun {...run} tint={layer.color} isTextShadow={layer.kind === 'shadow'} penSum="atGlyphX" />
      )}
    </CanvasItemGroup>
  );
}

export function Label({ solveNode, tint, rect, renderOrder, theme }: NativeControlComponentProps) {
  const props = painterView<LabelProperties>(solveNode);
  const style = labelStyleBox(solveNode);
  const inheritedClippingPlanes = useControlClipPlanes();
  // `clip_text` scissors this Label's own drawn ink to its rect
  // (`label.cpp:733-734`'s `canvas_item_set_clip`): always called (hooks run
  // unconditionally) but only consumed below when `props.clipText` is set.
  const ownRect = useMemo(() => ({ x: 0, y: 0, w: rect.w, h: rect.h }), [rect.w, rect.h]);
  const { anchorRef, clippingPlanes: ownClippingPlanes } = useWorldClipPlanes(ownRect);
  const clippingPlanes = props.clipText ? ownClippingPlanes : inheritedClippingPlanes;
  // Read in the render body, not a `useMemo`: `peekSceneFontMetrics` reads a WeakMap cache
  // that a later async load fills in place, so each render must look.
  const { metrics: fontMetrics, isLoading: isFontLoading } = labelFontState(solveNode);

  // `Label::_notification` draws the box before any text, so a loading font leaves it drawn.
  // The default `normal` box is empty: mounting no quad for it spares every Label its hooks.
  const box = mayDrawStyleBox(style) ? (
    <StyleBoxQuad styleBox={style} color={tint.own} rect={ownRect} renderOrder={renderOrder} />
  ) : null;

  // A settings font that is still loading draws nothing, never the theme font (ADR-0059).
  // The text is its own component, so a loading font runs none of its layout.
  return (
    <CanvasItemGroup ref={anchorRef}>
      {box}
      {!isFontLoading && (
        <LabelText
          solveNode={solveNode}
          props={props}
          tint={tint}
          rect={rect}
          renderOrder={renderOrder}
          theme={theme}
          contentMargin={style.contentMargin}
          fontMetrics={fontMetrics}
          clippingPlanes={clippingPlanes}
        />
      )}
    </CanvasItemGroup>
  );
}

type LabelTextProps = Pick<
  NativeControlComponentProps,
  'solveNode' | 'tint' | 'rect' | 'renderOrder' | 'theme'
> & {
  props: LabelProperties;
  contentMargin: ReturnType<typeof labelStyleBox>['contentMargin'];
  fontMetrics: ReturnType<typeof labelFontState>['metrics'];
  clippingPlanes: TextRunProps['clippingPlanes'];
};

/** The Label's text, laid out, trimmed, placed, revealed and drawn in its effect layers. */
function LabelText({
  solveNode,
  props,
  tint,
  rect,
  renderOrder,
  theme,
  contentMargin,
  fontMetrics,
  clippingPlanes,
}: LabelTextProps) {
  const themeResolved = useMemo(() => labelTextTheme(solveNode, props), [solveNode, props]);
  const labelSettings = solveNode.labelSettings;
  // A valid `label_settings` beats the theme outright: see its own doc.
  const textTheme = useMemo(
    () => labelEffectiveTextTheme(themeResolved, labelSettings, solveNode.constants),
    [themeResolved, labelSettings, solveNode.constants]
  );

  // Composed in sRGB: `TextRun` converts its `tint` once, internally.
  const tintColor = multiplyModulate(tint.own, textTheme.color);

  // label.cpp:828-883: the shadows and rings draw behind the fill, each with its own colour, and
  // the Label's modulate tints every layer as it tints the fill.
  const effectLayers = useMemo(() => labelEffectLayers(solveNode), [solveNode]);
  const layers = useMemo(
    () => [
      ...effectLayers
        .map((layer) => ({ ...layer, color: multiplyModulate(tint.own, layer.color) }))
        // A layer the modulate makes invisible draws nothing, so it gets no mesh.
        .filter((layer) => layer.color.a > 0),
      labelFillLayer(tintColor),
    ],
    [effectLayers, tint.own, tintColor]
  );

  // Label's own default is OFF (`label.h`'s `autowrap_mode` initialiser).
  const autowrapMode = clampAutowrapMode(props.autowrapMode, AutowrapMode.AUTOWRAP_OFF);
  const isFill = props.horizontalAlignment === HorizontalAlignment.HORIZONTAL_ALIGNMENT_FILL;
  // Autowrap on wraps the paragraphs of the solve at `rect.w`, which no share of its lines knows.
  const sharedLayout =
    autowrapMode === AutowrapMode.AUTOWRAP_OFF ? labelUnwrappedShape(solveNode, theme) : null;
  const wrapped = useMemo(
    () =>
      sharedLayout
        ? null
        : wrapParagraphs(labelParagraphs(solveNode, theme), {
            boxWidthPx: labelShapingWidthPx(rect.w, contentMargin),
            autowrapMode,
            autowrapTrimFlags: props.autowrapTrimFlags,
            lineSpacingPx: textTheme.lineSpacingPx,
          }),
    [
      sharedLayout,
      solveNode,
      theme,
      rect.w,
      contentMargin,
      autowrapMode,
      props.autowrapTrimFlags,
      textTheme.lineSpacingPx,
    ]
  );
  // A height change windows the shaped lines again and does not shape them again.
  const shown = useMemo((): WrappedLabelWindow => {
    if (!wrapped)
      return { layout: sharedLayout!, trimmedLine: null, hiddenParagraphLines: NO_HIDDEN_PARAGRAPH_LINES };
    const cut = {
      linesSkipped: props.linesSkipped ?? 0,
      maxLinesVisible: props.maxLinesVisible,
      contentHeightPx: rect.h - contentMargin.top - contentMargin.bottom,
      isFill,
    };
    return windowWrappedLabel(wrapped, cut, {
      lineSpacingPx: textTheme.lineSpacingPx,
      paragraphSpacingPx: textTheme.paragraphSpacingPx,
      fontHeightPx: labelFontHeightPx(fontMetrics, textTheme.fontSizePx),
    });
  }, [
    wrapped,
    sharedLayout,
    rect.h,
    contentMargin,
    props.linesSkipped,
    props.maxLinesVisible,
    isFill,
    textTheme.lineSpacingPx,
    textTheme.paragraphSpacingPx,
    textTheme.fontSizePx,
    fontMetrics,
  ]);
  const { layout, trimmedLine, hiddenParagraphLines } = shown;

  // label.cpp:266-267 -- a non-empty tab_stops always adds AFTER_LAST_TAB,
  // on top of whatever the scene's own justification_flags already set.
  const effectiveJustificationFlags = useMemo(() => {
    const base = props.justificationFlags ?? DEFAULT_JUSTIFICATION_FLAGS;
    return props.tabStopsPx && props.tabStopsPx.length > 0 ? base | JustificationFlag.AFTER_LAST_TAB : base;
  }, [props.justificationFlags, props.tabStopsPx]);

  // `_shape` trims at the shaping width, whatever clip_text says, before the line is aligned:
  // every line with autowrap off (`label.cpp:302-332`), and one shown line with it on (`:268-301`).
  const overrunFlags = useMemo(() => overrunFlagsForBehavior(props.overrunBehavior), [props.overrunBehavior]);
  const trim = useMemo((): LineTrim | undefined => {
    if (!overrunFlags.trim) return undefined;
    const options = { fontMetrics, fontSizePx: textTheme.fontSizePx, ellipsisChar: props.ellipsisChar };
    if (autowrapMode === AutowrapMode.AUTOWRAP_OFF) return { flags: overrunFlags, options };
    if (!trimmedLine) return undefined;
    const flags = {
      ...overrunFlags,
      enforceEllipsis: overrunFlags.enforceEllipsis || trimmedLine.enforceEllipsis,
    };
    return { flags, options, lineIndex: trimmedLine.lineIndex };
  }, [autowrapMode, overrunFlags, trimmedLine, fontMetrics, textTheme.fontSizePx, props.ellipsisChar]);

  // Godot aligns each line by its own width (`Label::_get_line_rect`), so each line
  // gets its own box top here, and `<TextRun>` anchors it at the baseline.
  const placements = useMemo(
    () =>
      layoutLabelLines(
        layout,
        rect.w,
        rect.h,
        props.horizontalAlignment,
        props.verticalAlignment,
        effectiveJustificationFlags,
        {
          rtl: solveNode.rtl,
          isAutowrapped: autowrapMode !== AutowrapMode.AUTOWRAP_OFF,
          trim,
          contentMargin,
          paragraphSpacingPx: textTheme.paragraphSpacingPx,
          hiddenParagraphLines,
        }
      ),
    [
      layout,
      rect.w,
      rect.h,
      props.horizontalAlignment,
      props.verticalAlignment,
      effectiveJustificationFlags,
      textTheme.paragraphSpacingPx,
      contentMargin,
      solveNode.rtl,
      autowrapMode,
      trim,
      hiddenParagraphLines,
    ]
  );

  // label.cpp:778-883's draw-time reveal: Godot ORs it with the overrun trim in
  // one draw loop. `visibleCharacters`/`visibleRatio` are `parseLabel`'s final
  // numbers, and VC_CHARS_BEFORE_SHAPING, the default, already ran before shaping.
  const revealedPlacements = useMemo(() => {
    const revealed = applyVisibleCharsReveal(placements.map(lineAtPens), {
      behavior: props.visibleCharactersBehavior ?? VisibleCharactersBehavior.VC_CHARS_BEFORE_SHAPING,
      text: layout.shapedText,
      visibleChars: props.visibleCharacters,
      visibleRatio: props.visibleRatio,
      rtl: solveNode.rtl,
    });
    return placements.map((placement, index) => ({ ...placement, line: revealed[index]! }));
  }, [
    placements,
    props.visibleCharactersBehavior,
    layout.shapedText,
    props.visibleCharacters,
    props.visibleRatio,
    solveNode.rtl,
  ]);

  const lineLayouts = useSoloLineLayouts(revealedPlacements, layout);

  const lineLayers = revealedPlacements.flatMap(({ y }, lineIndex) =>
    layers.map((layer, layerIndex) => ({ key: `${lineIndex}-${layerIndex}`, y, layer, lineIndex }))
  );

  // label.cpp:801,828-883
  return lineLayers.map(({ key, y, layer, lineIndex }, index) => (
    <LineLayer
      key={key}
      layer={layer}
      lineYPx={y}
      layout={lineLayouts[lineIndex]!}
      fontSizePx={textTheme.fontSizePx}
      clippingPlanes={clippingPlanes}
      renderOrder={textLayerRenderOrder(renderOrder, index, lineLayers.length)}
    />
  ));
}
