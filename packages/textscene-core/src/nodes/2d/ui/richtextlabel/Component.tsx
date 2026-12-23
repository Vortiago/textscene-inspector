/**
 * The native (WebGL canvas) painter for RichTextLabel: the BBCode subset
 * `[b]`/`[i]`/`[u]`/`[color]`/`[font_size]`/`[outline_size]`/`[outline_color]`/`[img]`,
 * drawn as one `<OutlinedTextRun>` per line and style run, or one `<RichTextImage>` per
 * `[img]`, through the text engine `<Label>` uses. Other tags are a non-goal.
 */
import { useCallback, useMemo } from 'react';
import type * as THREE from 'three';
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { painterView } from '../../../../r3f/controls/native/solveTree';
import { multiplyModulate, useItemLinearColorOf } from '../../../../r3f/canvasItemModulate';
import {
  ControlClipProvider,
  useControlClipPlanes,
  useWorldClipPlanes,
} from '../../../../r3f/controls/native/controlClipping';
import { ControlQuad } from '../../../../r3f/controls/native/controlQuad';
import { mayDrawStyleBox, StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { useIconOverride } from '../../../../r3f/controls/native/useIconTexture';
import { useNodeReference } from '../../../../resources/reading';
import { useByValue } from '../../../../r3f/hooks/useByValue';
import { sameData } from '../../../../utils/sameData';
import { clampAutowrapMode } from '../../../../r3f/controls/native/text/textLayout';
import {
  aboveOutlinedRunRenderOrder,
  OutlinedTextRun,
  textLayerRenderOrder,
} from '../../../../r3f/controls/native/text/OutlinedTextRun';
import { ScrollBarChrome } from '../shared/ScrollChrome';
import {
  richTextLabelUnderlineAlpha,
  RICH_TEXT_LABEL_DEFAULT_AUTOWRAP,
  layoutRichTextRuns,
  richTextImageLeftPx,
  richTextLabelTextTheme,
  runsReadBoxWidth,
  richTextSeparations,
  shapeRichText,
  styledTextRuns,
  underlineRectPx,
  type RichTextImagePlacement,
  type RichTextRunPlacement,
  type StyledTextRun,
} from './nativeSolver';
import { resolveRichTextFaces, richTextStylesInUse } from './styleFaces';
import { shapeBesideScrollBar } from './scrollBar';
import { richTextLabelStyleBox, richTextLabelTextRect, richTextWrapWidthPx } from './textRect';
import { scrollBarMinimumSize } from '../shared/scrollBarSolver';
import { internalScrollBarBoxes } from '../shared/scrollBarBoxes';
import { countedCharacters, richTextReveal, truncateRunsToCharacters } from './visibleCharacters';
import type { RichTextLabelProperties } from './types';
import type { Rgba } from '../../../../godot/math/math';
import { VisibleCharactersBehavior } from '../../../../godot/text/textServerEnums';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { ResolvedTextTheme, TextOutlineTheme } from '../../../../r3f/controls/native/textTheme';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';

/** The solved box reserves the space, then pad centers the image in it, rich_text_label.cpp:1092. */
function RichTextImage({
  placement,
  tint,
  resources,
  renderOrder,
}: {
  placement: RichTextImagePlacement;
  tint: Rgba;
  resources: SolveNode['resources'];
  renderOrder: number;
}) {
  const { spec, widthPx, heightPx } = placement;
  const toItemLinear = useItemLinearColorOf();
  const image = useIconOverride(useNodeReference(spec.path, resources), 'draw_rect', { region: spec.region });
  if (!image?.size?.x || !image.size.y) return null;
  const w = spec.pad ? Math.min(widthPx, image.size.x) : widthPx;
  const h = spec.pad ? Math.min(heightPx, image.size.y) : heightPx;

  const imageTint = multiplyModulate(tint, spec.color);

  return (
    <PositionedIcon
      rect={{ x: (widthPx - w) / 2, y: (heightPx - h) / 2, w, h }}
      texture={image}
      color={toItemLinear(imageTint)}
      opacity={imageTint.a}
      renderOrder={renderOrder}
    />
  );
}

/** An `[hr]`: the theme's solid white `horizontal_rule` icon, stretched over the solved box and tinted. */
function RichTextRule({
  placement,
  tint,
  renderOrder,
}: {
  placement: RichTextImagePlacement;
  tint: Rgba;
  renderOrder: number;
}) {
  const toItemLinear = useItemLinearColorOf();
  const imageTint = multiplyModulate(tint, placement.spec.color);
  return (
    <ControlQuad
      renderOrder={renderOrder}
      width={placement.widthPx}
      height={placement.heightPx}
      color={toItemLinear(imageTint)}
      opacity={imageTint.a}
    />
  );
}

/** The outline of a run with none: `OutlinedTextRun` draws no ring at a size of 0, whatever the colour. */
const NO_OUTLINE: TextOutlineTheme = { sizePx: 0, color: { r: 0, g: 0, b: 0, a: 0 } };

/**
 * The run's outline as `_draw_line` tints it: the outline colour with the alpha of the run's colour
 * (`font_outline_color * Color(1, 1, 1, font_color.a)`, `rich_text_label.cpp:1457`), then the control tint.
 */
function runOutline(
  placement: Pick<RichTextRunPlacement, 'outline' | 'color'>,
  ownTint: Rgba
): TextOutlineTheme {
  const { sizePx, color } = placement.outline;
  if (sizePx <= 0) return NO_OUTLINE;
  return { sizePx, color: multiplyModulate(ownTint, { ...color, a: color.a * placement.color.a }) };
}

interface RichTextBodyProps extends NativeControlComponentProps {
  /** What a `TextRun` clips to: the inherited planes, or this control's rect merged onto them. */
  clippingPlanes: readonly THREE.Plane[];
}

/** Reads the faces in the render body, not in a `useMemo`: a loaded font fills its cache in place. */
function useShapedRichText(
  solveNode: SolveNode,
  props: RichTextLabelProperties,
  rect: Rect2,
  textRect: Rect2,
  textTheme: ResolvedTextTheme
) {
  // Equal runs prove equal input: shaping reads the node only through the runs, faces and options.
  const runsAt = useCallback(
    (wrapWidthPx: number) =>
      styledTextRuns(solveNode, props, textTheme.color, textTheme.fontSizePx, wrapWidthPx),
    [solveNode, props, textTheme.color, textTheme.fontSizePx]
  );
  const fullWidthPx = richTextWrapWidthPx(textRect, 0);
  const runsAtFullWidth = useByValue(
    useMemo(() => runsAt(fullWidthPx), [runsAt, fullWidthPx]),
    sameData
  );
  const verticalBarBoxes = useByValue(internalScrollBarBoxes(solveNode).vertical, sameData);
  // The width `shapeBesideScrollBar` wraps at when the bar shows (`:3805`).
  const besideBarWidthPx = richTextWrapWidthPx(textRect, scrollBarMinimumSize(true, verticalBarBoxes).x);
  const readsBoxWidth = props.scrollActive && runsReadBoxWidth(runsAtFullWidth);
  const runsBesideBar = useByValue(
    useMemo(
      () => (readsBoxWidth ? runsAt(besideBarWidthPx) : null),
      [readsBoxWidth, runsAt, besideBarWidthPx]
    ),
    sameData
  );
  // RichTextLabel's own default is WORD_SMART (`rich_text_label.h:557`), not Label's OFF.
  const autowrapMode = clampAutowrapMode(props.autowrapMode, RICH_TEXT_LABEL_DEFAULT_AUTOWRAP);
  const stylesInUse = useMemo(() => richTextStylesInUse(runsAtFullWidth), [runsAtFullWidth]);
  const faces = resolveRichTextFaces(solveNode, stylesInUse);
  const { normal, bold, italic, boldItalic } = faces;
  const { lineSpacingPx, paragraphSeparationPx } = richTextSeparations(solveNode);
  const { rtl } = solveNode;
  const box = useMemo(
    () => ({
      w: rect.w,
      h: rect.h,
      textRect,
      scrollActive: props.scrollActive,
      scrollFollowing: props.scrollFollowing,
      scrollFollowingVisibleCharacters: props.scrollFollowingVisibleCharacters,
      rtl,
    }),
    [
      rect.w,
      rect.h,
      textRect,
      props.scrollActive,
      props.scrollFollowing,
      props.scrollFollowingVisibleCharacters,
      rtl,
    ]
  );

  const shapeAtWidth = useCallback(
    (shapedRuns: StyledTextRun[], boxWidthPx: number) =>
      shapeRichText(
        shapedRuns,
        { normal, bold, italic, boldItalic },
        {
          fontSizePx: textTheme.fontSizePx,
          boxWidthPx,
          autowrapMode,
          tabSize: props.tabSize,
          autowrapTrimFlags: props.autowrapTrimFlags,
          localizeNumeralSystem: props.localizeNumeralSystem,
          lineSpacingPx,
          paragraphSeparationPx,
        }
      ),
    [
      normal,
      bold,
      italic,
      boldItalic,
      textTheme.fontSizePx,
      autowrapMode,
      props.tabSize,
      props.autowrapTrimFlags,
      props.localizeNumeralSystem,
      lineSpacingPx,
      paragraphSeparationPx,
    ]
  );

  const runsOfWidth = useCallback(
    (wrapWidthPx: number) => {
      // Runs that read no box width serve every width.
      if (wrapWidthPx === fullWidthPx || !runsBesideBar) return runsAtFullWidth;
      if (wrapWidthPx === besideBarWidthPx) return runsBesideBar;
      throw new Error(`expected a wrap width of ${fullWidthPx} or ${besideBarWidthPx}, got ${wrapWidthPx}`);
    },
    [fullWidthPx, runsAtFullWidth, besideBarWidthPx, runsBesideBar]
  );
  const shaped = useMemo(
    () =>
      shapeBesideScrollBar(
        (wrapWidthPx) => {
          const runs = runsOfWidth(wrapWidthPx);
          return { runs, layout: shapeAtWidth(runs, wrapWidthPx) };
        },
        box,
        verticalBarBoxes
      ),
    [runsOfWidth, shapeAtWidth, box, verticalBarBoxes]
  );

  const { visibleCharacters, visibleRatio, visibleRatioDrives, visibleCharactersBehavior } = props;
  const reveal = useMemo(() => {
    // Without a budget the count is unread, so a label that shows everything skips it.
    if ((visibleCharacters === undefined || visibleCharacters < 0) && !visibleRatioDrives) return undefined;
    return richTextReveal(
      { visibleCharacters, visibleRatio, visibleRatioDrives, visibleCharactersBehavior },
      rtl,
      countedCharacters(shaped.runs)
    );
  }, [visibleCharacters, visibleRatio, visibleRatioDrives, visibleCharactersBehavior, rtl, shaped.runs]);

  // Before Shaping draws a prefix shaped on its own, so a typewriter reveal wraps as it grows. Only
  // this prefix depends on the reveal: the full shape above, which the heights and the bar read, does not.
  const isBeforeShaping = reveal?.behavior === VisibleCharactersBehavior.VC_CHARS_BEFORE_SHAPING;
  const shown = useMemo(() => {
    if (!reveal || !isBeforeShaping) return undefined;
    const { runs, layout, wrapWidthPx } = shaped;
    const shownRuns = truncateRunsToCharacters(runs, reveal.characters);
    // A cut that keeps the text whole returns the same runs, so its layout is reused.
    const isUncut = shownRuns === runs;
    return {
      runs: shownRuns,
      layout: isUncut ? layout : shapeAtWidth(shownRuns, wrapWidthPx),
    };
  }, [shaped, reveal, isBeforeShaping, shapeAtWidth]);

  return { ...shaped, shown, isBeforeShaping, reveal };
}

/** The lines and images of a RichTextLabel, and its scrollbar. A `ControlQuad` reads its clip from context, a `TextRun` from `clippingPlanes`. */
function RichTextBody({
  solveNode,
  tint,
  childTint,
  rect,
  renderOrder,
  slot,
  snapToPixels,
  clippingPlanes,
  theme,
}: RichTextBodyProps) {
  const props = painterView<RichTextLabelProperties>(solveNode);
  const toItemLinear = useItemLinearColorOf();
  const textTheme = useMemo(() => richTextLabelTextTheme(solveNode, props), [solveNode, props]);
  const styleBox = richTextLabelStyleBox(solveNode);
  const ownRect = useMemo(() => ({ x: 0, y: 0, w: rect.w, h: rect.h }), [rect.w, rect.h]);
  const textRect = useMemo(() => richTextLabelTextRect(styleBox, ownRect), [styleBox, ownRect]);
  const underlineAlpha = richTextLabelUnderlineAlpha(solveNode);
  const underlineOrder = aboveOutlinedRunRenderOrder(renderOrder); // rich_text_label.cpp:1244,1258,1571
  const imageOrder = textLayerRenderOrder(renderOrder, 1, 4); // rich_text_label.cpp:1071-1073

  const {
    runs,
    layout,
    shown,
    isBeforeShaping,
    contentHeightPx,
    reveal,
    wrapWidthPx,
    textOriginXPx,
    scrollOffsetPx,
    scrollBar,
  } = useShapedRichText(solveNode, props, rect, textRect, textTheme);

  // The alignment property and the `[center]`/`[right]`/`[left]`/`[fill]` tags
  // (`rich_text_label.cpp:5681-5696`) resolve through one `_find_alignment`
  // port. A FILL paragraph fits the text rect by `justification_flags`.
  const placements = useMemo(
    () =>
      layoutRichTextRuns(shown?.runs ?? runs, shown?.layout ?? layout, {
        boxWidthPx: wrapWidthPx,
        boxHeightPx: textRect.h,
        boxTopPx: textRect.y,
        scrollOffsetPx,
        horizontalAlignment: props.horizontalAlignment,
        verticalAlignment: props.verticalAlignment,
        reveal,
        fullText: isBeforeShaping ? { heightPx: contentHeightPx, lineCount: layout.lines.length } : undefined,
      }),
    [
      runs,
      layout,
      shown,
      isBeforeShaping,
      contentHeightPx,
      reveal,
      wrapWidthPx,
      textRect,
      scrollOffsetPx,
      props.horizontalAlignment,
      props.verticalAlignment,
    ]
  );

  const hasImage = placements.some(({ image }) => image);

  return (
    <>
      {mayDrawStyleBox(styleBox) && (
        <StyleBoxQuad styleBox={styleBox} color={tint.own} rect={ownRect} renderOrder={renderOrder} />
      )}
      <CanvasItemGroup position={[textOriginXPx, 0, 0]}>
        {placements.map((placement, index) => {
          const y = placement.lineTopPx;
          if (placement.image) {
            const leftPx = richTextImageLeftPx(textOriginXPx, placement.image.xPx, placement.lineOffsetXPx);
            return (
              <CanvasItemGroup key={index} position={[leftPx - textOriginXPx, -(y + placement.image.yPx), 0]}>
                {placement.image.spec.solid ? (
                  <RichTextRule placement={placement.image} tint={tint.own} renderOrder={imageOrder} />
                ) : (
                  <RichTextImage
                    placement={placement.image}
                    tint={tint.own}
                    resources={solveNode.resources}
                    renderOrder={imageOrder}
                  />
                )}
              </CanvasItemGroup>
            );
          }
          // `lineTopPx` sums the earlier lines' heights, since font sizes vary by line.
          // The tint multiplies in sRGB and `<TextRun>` converts once.
          const runTint = multiplyModulate(tint.own, placement.color);
          const outline = runOutline(placement, tint.own);
          // `[u]` is a stroke on the line's own baseline with the paragraph's metrics,
          // snapped to whole pixel rows, at `underline_alpha` times the opacity.
          const underline = placement.underline
            ? underlineRectPx(
                placement.layout.lines[0]!.glyphs,
                placement.layout.lines[0]!.ascentPx,
                placement.underline,
                theme.scale,
                { x: textOriginXPx, y }
              )
            : null;
          return (
            <CanvasItemGroup key={index} position={[placement.layoutXPx, -y, 0]}>
              <OutlinedTextRun
                layout={placement.layout}
                penSum={placement.penSum}
                outline={outline}
                isFillRaised={hasImage}
                fontSizePx={placement.fontSizePx}
                tint={runTint}
                clippingPlanes={clippingPlanes}
                renderOrder={renderOrder}
              />
              {underline && (
                <CanvasItemGroup position={[underline.x0, -underline.topPx, 0]}>
                  <ControlQuad
                    width={underline.x1 - underline.x0}
                    height={underline.heightPx}
                    color={toItemLinear(runTint)}
                    opacity={runTint.a * underlineAlpha}
                    renderOrder={underlineOrder}
                  />
                </CanvasItemGroup>
              )}
            </CanvasItemGroup>
          );
        })}
      </CanvasItemGroup>
      {scrollBar && (
        // `vscroll` is an `INTERNAL_MODE_FRONT` child (`rich_text_label.cpp:8208`): it paints
        // over the text, under any regular child.
        <ScrollBarChrome
          bar={scrollBar}
          boxes={internalScrollBarBoxes(solveNode).vertical}
          color={childTint.own}
          chromeSlot={slot}
          snapToPixels={snapToPixels}
        />
      )}
    </>
  );
}

/** `clip_contents` clips to the control's own rect, merged onto the inherited clip (`control.cpp:3948`). */
function ClippedRichTextLabel(props: NativeControlComponentProps) {
  const { rect } = props;
  const ownRect = useMemo(() => ({ x: 0, y: 0, w: rect.w, h: rect.h }), [rect.w, rect.h]);
  const { anchorRef, clippingPlanes, clip } = useWorldClipPlanes(ownRect);
  return (
    <CanvasItemGroup ref={anchorRef}>
      <ControlClipProvider value={clip}>
        <RichTextBody {...props} clippingPlanes={clippingPlanes} />
      </ControlClipProvider>
    </CanvasItemGroup>
  );
}

function UnclippedRichTextLabel(props: NativeControlComponentProps) {
  return <RichTextBody {...props} clippingPlanes={useControlClipPlanes()} />;
}

/** The painter. `clip_contents` is true by default for this node (`rich_text_label.cpp:8225`). */
export function RichTextLabel(props: NativeControlComponentProps) {
  const { clipContents } = painterView<RichTextLabelProperties>(props.solveNode);
  return clipContents ? <ClippedRichTextLabel {...props} /> : <UnclippedRichTextLabel {...props} />;
}
