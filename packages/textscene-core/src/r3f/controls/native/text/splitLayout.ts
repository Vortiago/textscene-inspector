import type { GlyphPlacement, TextLayoutResult } from './textLayout';

/** @canonical split a shaped layout into one layout for each group of its glyphs, each glyph at its place on its line */
export function splitLayout<Group>(
  layout: TextLayoutResult,
  groupOf: (glyph: GlyphPlacement) => Group | undefined
): Map<Group, TextLayoutResult> {
  const linesByGroup = new Map<Group, GlyphPlacement[][]>();
  layout.lines.forEach((line, lineIndex) => {
    for (const glyph of line.glyphs) {
      const group = groupOf(glyph);
      if (group === undefined) continue;
      let lines = linesByGroup.get(group);
      if (!lines) linesByGroup.set(group, (lines = layout.lines.map(() => [])));
      lines[lineIndex]!.push(glyph);
    }
  });
  return new Map(
    [...linesByGroup].map(([group, glyphsByLine]) => [
      group,
      {
        ...layout,
        lines: layout.lines.map((line, lineIndex) => ({ ...line, glyphs: glyphsByLine[lineIndex]! })),
      },
    ])
  );
}
