import type { Rect2 } from '../../../../godot/math/rect2';
import type { ResolvedStyleBox } from '../../../../r3f/controls/native/parseStyleBox';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { contentRect } from '../../../../r3f/controls/native/styleBoxFlat';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';

/** `theme_cache.normal_style` (`rich_text_label.cpp:7826`). */
export function richTextLabelStyleBox(n: SolveNode): ResolvedStyleBox {
  return requiredThemeItem(n.styleBoxes, 'normal');
}

/** `_get_text_rect` in the space of the control (`rich_text_label.cpp:158-160`). */
export function richTextLabelTextRect(box: ResolvedStyleBox, control: Pick<Rect2, 'w' | 'h'>): Rect2 {
  return contentRect({ x: 0, y: 0, w: control.w, h: control.h }, box);
}

/** The `int p_width` that a line wraps and aligns at (`rich_text_label.h:672-673`). */
export function richTextWrapWidthPx(textRect: Rect2, barWidthPx: number): number {
  return Math.trunc(textRect.w - barWidthPx);
}
