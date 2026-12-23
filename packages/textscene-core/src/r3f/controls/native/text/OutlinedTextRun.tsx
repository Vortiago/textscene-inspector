/**
 * `<OutlinedTextRun>`: a `<TextRun>` that draws the theme text outline of a Control that draws a
 * text buffer (`button.cpp:458-462`, `link_button.cpp:294-301` and others): a stroked ring, then
 * the fill.
 */
import { useMemo } from 'react';
import { multiplyModulate } from '../../../canvasItemModulate';
import type { Rgba } from '../../../../godot/math/math';
import { outlineStrokeWidthPx } from './textOutline';
import { resolveTextOutline, type TextOutlineTheme } from '../textTheme';
import type { ShareNode } from '../solveTree';
import { TextRun, type TextRunProps } from './TextRun';
import type { TextLayoutResult } from './textLayout';

/**
 * The render order of layer `index` of `count` stacked text layers: the layers spread over the
 * one unit below the next Control's order, so they keep their draw order, which three does not
 * keep for two runs of one order, and none reaches the Control that follows.
 */
export function textLayerRenderOrder(renderOrder: number, index: number, count: number): number {
  return renderOrder + index / count;
}

/** `outline` multiplied by the Control's own tint, in sRGB, as `<TextRun>` converts it once. */
export function useTintedOutline({ color, sizePx }: TextOutlineTheme, ownTint: Rgba): TextOutlineTheme {
  return useMemo(() => ({ color: multiplyModulate(color, ownTint), sizePx }), [color, sizePx, ownTint]);
}

/** The outline theme of `n`, tinted by {@link useTintedOutline}. */
export function useTintedTextOutline(
  n: Pick<ShareNode, 'colors' | 'constants'>,
  ownTint: Rgba
): TextOutlineTheme {
  return useTintedOutline(resolveTextOutline(n), ownTint);
}

type RunLookProps = Pick<
  TextRunProps,
  'layout' | 'fontSizePx' | 'tint' | 'clippingPlanes' | 'renderOrder' | 'penSum'
>;

type OutlineRingRunProps = RunLookProps & {
  /** `outline_size` in px. */
  sizePx: number;
};

/**
 * One stroked outline ring, without the fill (ADR-0069). A canvas face strokes its own ring, a
 * BMFont draws its outline set, and `TextRun` strokes the bundled face on its canvas face.
 */
export function OutlineRingRun({ sizePx, ...run }: OutlineRingRunProps) {
  return <TextRun {...run} strokeWidthPx={outlineStrokeWidthPx(sizePx)} />;
}

export type OutlinedTextRunProps = RunLookProps & {
  /** Already tinted. */
  outline: TextOutlineTheme;
  /** Draws the fill at the order it has over a ring, for a Control that draws between the two. */
  isFillRaised?: boolean;
};

/** `layout` as `shaped_text_draw_outline` draws it: each line's `outlineGlyphs` where it has them. */
function outlineLayout(layout: TextLayoutResult): TextLayoutResult {
  if (!layout.lines.some((line) => line.outlineGlyphs)) return layout;
  return {
    ...layout,
    lines: layout.lines.map((line) => (line.outlineGlyphs ? { ...line, glyphs: line.outlineGlyphs } : line)),
  };
}

/** No outline draws at a size of 0 or a zero alpha (`button.cpp:460`). */
function hasOutlineRing(outline: TextOutlineTheme): boolean {
  return outline.sizePx > 0 && outline.color.a > 0;
}

type TextOutlineRingProps = Omit<RunLookProps, 'tint'> & {
  /** Already tinted. */
  outline: TextOutlineTheme;
};

/** The theme outline ring of `layout` without its fill, as ItemList draws it under a fill it hides (`item_list.cpp:1672-1688`). */
export function TextOutlineRing({ layout, outline, ...run }: TextOutlineRingProps) {
  const ringLayout = useMemo(() => outlineLayout(layout), [layout]);
  if (!hasOutlineRing(outline)) return null;
  return <OutlineRingRun {...run} layout={ringLayout} tint={outline.color} sizePx={outline.sizePx} />;
}

/** The layers of an outlined run with a ring: the ring, then the fill. */
const OUTLINED_RUN_LAYERS = 2;

/**
 * The render order of what a Control draws over its outlined run, as LinkButton draws its
 * underline after the text (`link_button.cpp:292-313`): above every layer of the run.
 */
export function aboveOutlinedRunRenderOrder(renderOrder: number): number {
  return textLayerRenderOrder(renderOrder, OUTLINED_RUN_LAYERS, OUTLINED_RUN_LAYERS + 1);
}

export function OutlinedTextRun({
  layout,
  outline,
  isFillRaised,
  renderOrder = 0,
  ...run
}: OutlinedTextRunProps) {
  const layerCount = isFillRaised || hasOutlineRing(outline) ? OUTLINED_RUN_LAYERS : 1;
  return (
    <>
      <TextOutlineRing
        {...run}
        layout={layout}
        outline={outline}
        renderOrder={textLayerRenderOrder(renderOrder, 0, layerCount)}
      />
      <TextRun
        {...run}
        layout={layout}
        renderOrder={textLayerRenderOrder(renderOrder, layerCount - 1, layerCount)}
      />
    </>
  );
}
