import { isWhitespace } from '../../../../godot/string/charUtils';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { Vector2 } from '../../../../godot/math/vector';
import { shapedLineHeightPx, type LineExtentPx } from '../../../../r3f/controls/native/text/lineExtent';
import { isTabChar, type GlyphPlacement } from '../../../../r3f/controls/native/text/textLayout';
import { textEditRowBaselinePx } from './nativeSolver';
import type { TextEditProperties } from './types';

type WhitespaceIconName = 'tab' | 'space';

type WhitespaceDraws = Pick<TextEditProperties, 'drawTabs' | 'drawSpaces'>;

export interface WhitespaceIcon {
  name: WhitespaceIconName;
  glyphIndex: number;
  /** From the row's pen origin and the top of its text. */
  rect: Rect2;
}

interface WhitespaceRow {
  line: LineExtentPx & { glyphs: readonly GlyphPlacement[] };
  originXPx: number;
  textTopPx: number;
  /** How many glyphs the draw walk of the row visits. */
  walkedGlyphCount: number;
}

/** A tab is whitespace too, and takes that icon without `draw_tabs` (text_server_adv.cpp:6371-6378). */
function iconNameOf(char: string, { drawTabs, drawSpaces }: WhitespaceDraws): WhitespaceIconName | null {
  if (drawTabs && isTabChar(char)) return 'tab';
  return drawSpaces && isWhitespace(char) ? 'space' : null;
}

/** text_edit.cpp:1631,1713-1718: two `int` steps, so a half pixel above the baseline goes down. */
function iconTopPx({ line, textTopPx }: WhitespaceRow, heightPx: number): number {
  const fromBaselinePx = Math.trunc((shapedLineHeightPx(line) - heightPx) / 2 - line.ascentPx);
  return textEditRowBaselinePx(textTopPx, line.ascentPx) + fromBaselinePx - textTopPx;
}

/** The `draw_tabs` and `draw_spaces` icons of a row, none for a glyph left of `xMarginBeginPx`. */
export function textEditWhitespaceIcons(
  row: WhitespaceRow,
  xMarginBeginPx: number,
  draws: WhitespaceDraws,
  sizes: Readonly<Record<WhitespaceIconName, Vector2>>
): WhitespaceIcon[] {
  if (!draws.drawTabs && !draws.drawSpaces) return [];
  return row.line.glyphs.slice(0, row.walkedGlyphCount).flatMap((glyph, glyphIndex) => {
    const name = iconNameOf(glyph.char, draws);
    if (!name || row.originXPx + glyph.x < xMarginBeginPx) return [];
    const { x: w, y: h } = sizes[name];
    const insetPx = name === 'space' ? Math.trunc((glyph.advance - w) / 2) : 0;
    return [{ name, glyphIndex, rect: { x: glyph.x + insetPx, y: iconTopPx(row, h), w, h } }];
  });
}
