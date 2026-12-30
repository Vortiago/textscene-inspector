/**
 * The painter pieces ScrollContainer and ItemList share: one scrollbar (track and grabber) and one
 * `scroll_hint_*` fade, drawn from a placement a native solver computed.
 */
import { CanvasItemGroup } from '../../../../r3f/components/CanvasItemGroup';
import { canvasSubOrder, canvasSubOrders, type CanvasSlot } from '../../../../r3f/canvasItemState';
import { StyleBoxQuad } from '../../../../r3f/controls/native/StyleBoxQuad';
import { PositionedIcon } from '../../../../r3f/controls/native/PositionedIcon';
import { useTiledNodeIcon } from '../../../../r3f/controls/native/useIconTexture';
import type { ThemedIconRef } from '../../../../r3f/controls/native/solveTree';
import { useItemLinearColor } from '../../../../r3f/canvasItemModulate';
import { SCROLL_HINT_ICON_SIZES, SCROLL_HINT_ICONS } from '../../../../r3f/controls/native/themeIcons';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { Rgba } from '../../../../godot/math/math';
import { BuiltControlItem } from './BuiltControlItem';
import type { ScrollBarBoxes, ScrollBarPlacement, ScrollHintPlacement } from './scrollBarSolver';

/**
 * The pieces of a scroll chrome in its slot: a hint draws above what the slot names and below both
 * scrollbars (`scroll_container.cpp:905-924`). A bare slot key would tie with that item, and three
 * would put the fade under an opaque one.
 */
const SCROLL_CHROME_PIECES = ['hints', 'bars'] as const;

function scrollChromeOrders(chromeSlot: CanvasSlot) {
  return canvasSubOrders(chromeSlot, SCROLL_CHROME_PIECES);
}

interface ScrollHintChromeProps {
  hint: ScrollHintPlacement;
  icon: ThemedIconRef | undefined;
  isTiled: boolean;
  /** The hint's theme colour times its item's tint, in sRGB. */
  color: Rgba;
  /** See `ScrollBarChromeProps.chromeSlot`. */
  chromeSlot: CanvasSlot;
}

/** texture_rect.cpp:92-93, item_list.cpp:1718 */
function mirroredHintRect({ rect, flipH, flipV }: ScrollHintPlacement): Rect2 {
  return { ...rect, w: flipH ? -rect.w : rect.w, h: flipV ? -rect.h : rect.h };
}

export function ScrollHintChrome({ hint, icon, isTiled, color, chromeSlot }: ScrollHintChromeProps) {
  const axis = hint.vertical ? 'vertical' : 'horizontal';
  const tiledSize = isTiled ? { x: hint.rect.w, y: hint.rect.h } : undefined;
  const drawnIcon = useTiledNodeIcon(icon, SCROLL_HINT_ICONS[axis], SCROLL_HINT_ICON_SIZES[axis], tiledSize);
  const linearColor = useItemLinearColor(color);
  const renderOrder = scrollChromeOrders(chromeSlot).hints.key;
  return (
    <PositionedIcon
      rect={mirroredHintRect(hint)}
      texture={drawnIcon}
      color={linearColor}
      opacity={color.a}
      renderOrder={renderOrder}
      canvasKey={renderOrder}
    />
  );
}

interface ScrollBarChromeProps {
  bar: ScrollBarPlacement;
  boxes: ScrollBarBoxes;
  /** Raw sRGB, which `<StyleBoxQuad>` composes into both boxes. */
  color: Rgba;
  /**
   * The slot the chrome draws inside, below the next sibling. ScrollContainer passes its
   * `chromeSlot`: its bars are `INTERNAL_MODE_BACK` children (`scroll_container.cpp:919,924`) that
   * paint after every descendant. ItemList passes its own key's slot: its bars are
   * `INTERNAL_MODE_FRONT` children (`item_list.cpp:2472,2476`) that paint over its rows and under
   * its regular children.
   */
  chromeSlot: CanvasSlot;
  snapToPixels: boolean;
  name?: string;
}

/** The draw-order keys of a bar's track and of its grabber, which paints over the track. */
function scrollBarRenderOrders(chromeSlot: CanvasSlot): { track: number; grabber: number } {
  const bars = scrollChromeOrders(chromeSlot).bars;
  return { track: bars.key, grabber: canvasSubOrder(bars).key };
}

// scroll_bar.cpp:326-344
/** One scrollbar's track and grabber. The grabber is no item, so it draws unrounded inside the bar's. */
export function ScrollBarChrome({ bar, boxes, color, chromeSlot, snapToPixels, name }: ScrollBarChromeProps) {
  if (!bar.visible) return null;
  const { track: trackKey, grabber: grabberKey } = scrollBarRenderOrders(chromeSlot);
  return (
    <BuiltControlItem name={name} position={bar.rect} renderOrder={trackKey} snapToPixels={snapToPixels}>
      <StyleBoxQuad styleBox={boxes.scroll} color={color} rect={bar.rect} renderOrder={trackKey} />
      <CanvasItemGroup position={[bar.grabberRect.x, -bar.grabberRect.y, 0]} renderOrder={grabberKey}>
        <StyleBoxQuad
          styleBox={boxes.grabber}
          color={color}
          rect={bar.grabberRect}
          renderOrder={grabberKey}
        />
      </CanvasItemGroup>
    </BuiltControlItem>
  );
}
