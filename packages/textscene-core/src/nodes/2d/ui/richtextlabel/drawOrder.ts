import { sameData } from '../../../../utils/sameData';
import type { RichTextRunPlacement } from './nativeSolver';

interface PlacedRun {
  placement: RichTextRunPlacement;
  /** The run's place in the label, which a longer reveal keeps. */
  runIndex: number;
}

/** One draw of a RichTextLabel: an image or a rule, or the outline, the glyphs or the underline of a run. */
export interface RichTextPiece extends PlacedRun {
  kind: 'outline' | 'object' | 'glyphs' | 'underline';
}

/** The draws of a label in Godot's order: every draw of a wrapped line comes before the next line. */
export function richTextPieces(placements: readonly RichTextRunPlacement[]): RichTextPiece[] {
  return drawnRows(placements).flatMap(rowPieces);
}

/** The runs in groups that draw whole, one after the other: each marker, then each line. */
// rich_text_label.cpp:968,1018-1040
function drawnRows(placements: readonly RichTextRunPlacement[]): PlacedRun[][] {
  const rows: PlacedRun[][] = [];
  placements.forEach((placement, runIndex) => {
    const before = placements[runIndex - 1];
    if (!before || before.isMarker || before.lineIndex !== placement.lineIndex) rows.push([]);
    rows.at(-1)!.push({ placement, runIndex });
  });
  return rows;
}

// rich_text_label.cpp:1071-1073,1155,1202
function rowPieces(row: readonly PlacedRun[]): RichTextPiece[] {
  const outlined = row.filter(({ placement }) => !placement.image && placement.outline.sizePx > 0);
  const objects = row.filter(({ placement }) => placement.image);
  return [
    ...outlined.map((run): RichTextPiece => ({ ...run, kind: 'outline' })),
    ...objects.map((run): RichTextPiece => ({ ...run, kind: 'object' })),
    ...textPieces(row),
  ];
}

/** The glyphs of a row, with each underline after the last run it reaches under. */
// rich_text_label.cpp:1241-1258,1567-1572
function textPieces(row: readonly PlacedRun[]): RichTextPiece[] {
  const pieces: RichTextPiece[] = [];
  let stretch: RichTextPiece[] = [];
  row.forEach((run, i) => {
    const before = row[i - 1];
    if (before && !sharesUnderline(before.placement, run.placement)) {
      pieces.push(...stretch);
      stretch = [];
    }
    if (!run.placement.image) pieces.push({ ...run, kind: 'glyphs' });
    if (run.placement.underline) stretch.push({ ...run, kind: 'underline' });
  });
  return [...pieces, ...stretch];
}

function sharesUnderline(a: RichTextRunPlacement, b: RichTextRunPlacement): boolean {
  return a.underline !== null && b.underline !== null && sameData(a.color, b.color);
}
