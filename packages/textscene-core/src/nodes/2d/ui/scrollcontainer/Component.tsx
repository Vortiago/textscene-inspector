/**
 * The native (WebGL canvas) painter for `ScrollContainer`: it clips its
 * subtree through `ControlClipContext` and draws the themed scrollbars and
 * scroll hints. `scene/gui/scroll_bar.cpp` has no autohide gate on a grabber.
 */
import { useMemo } from 'react';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { createSolveContext } from '../../../../r3f/controls/native/controlRectSolver';
import { measureText } from '../../../../r3f/controls/native/text/measurer';
import { ClippedContents } from '../../../../r3f/controls/native/controlClipping';
import { BuiltControlPixels } from '../../../../r3f/components/LitCanvasItemPixels';
import type { CanvasSlot } from '../../../../r3f/canvasItemState';
import { painterView, type SolveNode } from '../../../../r3f/controls/native/solveTree';
import {
  controlDrawTransformOf,
  snappedControlOrigin,
} from '../../../../r3f/controls/native/controlPixelSnap';
import type { ScrollContainerProperties } from './types';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { tintColor } from '../../../../r3f/controls/native/buttonBase';
import type { Rgba } from '../../../../godot/math/math';
import type { ScrollHintPlacement } from '../shared/scrollBarSolver';
import { ScrollBarChrome, ScrollHintChrome } from '../shared/ScrollChrome';
import { scrollContainerScrollBars, scrollContainerLayoutChannel } from './nativeSolver';
import { internalScrollBarBoxes } from '../shared/scrollBarBoxes';
import { SCROLL_HINT_BOTTOM_RIGHT, SCROLL_HINT_TOP_LEFT } from './internalBackPieces';
import {
  SCROLL_CONTAINER_H_SCROLL_NAME,
  SCROLL_CONTAINER_V_SCROLL_NAME,
} from '../../../../godot/scene/scrollContainer';

interface ScrollHintProps {
  /** Null where Godot hides the TextureRect. */
  hint: ScrollHintPlacement | null;
  solveNode: SolveNode;
  tint: Rgba;
  chromeSlot: CanvasSlot;
  snapToPixels: boolean;
}

/** `scroll_container.cpp:622,632,640,650` */
function ScrollHint({ hint, solveNode, tint, chromeSlot, snapToPixels }: ScrollHintProps) {
  if (!hint) return null;
  const { icons, colors } = solveNode;
  const iconName = hint.vertical ? 'scroll_hint_vertical' : 'scroll_hint_horizontal';
  const origin = snappedControlOrigin(hint.rect, controlDrawTransformOf({}, hint.rect), snapToPixels);
  return (
    <BuiltControlPixels>
      <ScrollHintChrome
        hint={{ ...hint, rect: { ...hint.rect, ...origin } }}
        icon={icons[iconName]}
        isTiled={painterView<ScrollContainerProperties>(solveNode).tileScrollHint === true}
        color={tintColor(requiredThemeItem(colors, `${iconName}_color`), tint)}
        chromeSlot={chromeSlot}
      />
    </BuiltControlPixels>
  );
}

export function ScrollContainer({
  solveNode,
  childTint,
  rect,
  chromeSlot,
  pieceSlots,
  theme,
  snapToPixels,
  children,
  meta,
}: NativeControlComponentProps) {
  const cachedLayout = scrollContainerLayoutChannel.open(meta) ?? null;
  // Fallback when no layout is sealed: a fresh SolveContext on the real
  // solve's theme and measurer. `solveNode` busts its path-keyed minimum-size
  // cache, so a child whose texture arrives later is not measured stale.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const solveCtx = useMemo(() => createSolveContext(theme, measureText), [theme, solveNode]);
  const layout = useMemo(
    () => cachedLayout ?? scrollContainerScrollBars(solveNode, solveCtx, rect),
    [cachedLayout, solveNode, solveCtx, rect]
  );

  // `scroll_container.cpp:909-924`
  const scrollBarBoxes = internalScrollBarBoxes(solveNode);

  return (
    // scroll_container.cpp:940
    <ClippedContents size={rect}>
      <ScrollHint
        hint={layout.hints.topLeft}
        solveNode={solveNode}
        tint={childTint.own}
        snapToPixels={snapToPixels}
        chromeSlot={pieceSlots.get(SCROLL_HINT_TOP_LEFT) ?? chromeSlot}
      />
      <ScrollHint
        hint={layout.hints.bottomRight}
        solveNode={solveNode}
        tint={childTint.own}
        snapToPixels={snapToPixels}
        chromeSlot={pieceSlots.get(SCROLL_HINT_BOTTOM_RIGHT) ?? chromeSlot}
      />
      {/* scroll_container.cpp:919,924 */}
      <ScrollBarChrome
        name={SCROLL_CONTAINER_H_SCROLL_NAME}
        bar={layout.horizontal}
        boxes={scrollBarBoxes.horizontal}
        color={childTint.own}
        chromeSlot={pieceSlots.get(SCROLL_CONTAINER_H_SCROLL_NAME) ?? chromeSlot}
        snapToPixels={snapToPixels}
      />
      <ScrollBarChrome
        name={SCROLL_CONTAINER_V_SCROLL_NAME}
        bar={layout.vertical}
        boxes={scrollBarBoxes.vertical}
        color={childTint.own}
        chromeSlot={pieceSlots.get(SCROLL_CONTAINER_V_SCROLL_NAME) ?? chromeSlot}
        snapToPixels={snapToPixels}
      />
      {children}
    </ClippedContents>
  );
}
