/**
 * Splits a shaped layout into one layout per face its glyphs draw in, since each painter draws one
 * face (`TextRun.tsx`). A glyph from the **Fallback chain** keeps its place on its line.
 */
import { splitLayout } from './splitLayout';
import type { TextLayoutResult } from './textLayout';
import { perObject } from '@textscene/utils/perObject';

/** One list per layout, so a painter memoised on each layout keeps its hits. */
export const faceLayouts = perObject(splitByFace);

function splitByFace(layout: TextLayoutResult): readonly TextLayoutResult[] {
  // One face is the common case, and it keeps the layout itself without a copy.
  if (layout.lines.every((line) => line.glyphs.every((glyph) => glyph.fontMetrics === layout.fontMetrics)))
    return [layout];
  return [...splitLayout(layout, (glyph) => glyph.fontMetrics)].map(([fontMetrics, faceLayout]) => ({
    ...faceLayout,
    fontMetrics,
  }));
}
