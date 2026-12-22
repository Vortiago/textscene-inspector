/**
 * The four faces a RichTextLabel draws in: normal, bold, italics and bold italics. Each reads its
 * own theme key (`RichTextLabel::_find_font`, `scene/gui/rich_text_label.cpp:3226-3296`), and
 * where no theme defines it, the key ends at a `FontVariation` over the default font that
 * `scene/theme/default_theme.cpp:1366-1403` builds.
 */
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import {
  withVariation,
  type FontMetrics,
  type GlyphVariation,
} from '../../../../r3f/controls/native/text/fontMetrics';
import {
  NO_FACE_SPACING,
  NO_SPACING,
  withReportedSpacing,
  withSpacing,
} from '../../../../r3f/controls/native/text/fontSpacing';
import type { StyledTextRun } from './nativeSolver';
import {
  resolveNodeFontMetrics,
  resolveNodeFontMetricsOr,
} from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import {
  RICH_TEXT_LABEL_NORMAL_FONT_KEY,
  RICH_TEXT_LABEL_BOLD_FONT_KEY,
  RICH_TEXT_LABEL_ITALIC_SKEW,
  RICH_TEXT_LABEL_BOLD_EMBOLDEN,
} from '../../../../godot/scene/defaultTheme/richTextLabel';

const ITALICS_FONT_KEY = 'italics_font';
const BOLD_ITALICS_FONT_KEY = 'bold_italics_font';

type TextStyle = Pick<StyledTextRun, 'bold' | 'italic'>;

/** Which styled faces a run list draws in. */
export interface RichTextStylesInUse {
  bold: boolean;
  italic: boolean;
  boldItalic: boolean;
}

export interface RichTextFaces {
  readonly normal: FontMetrics;
  readonly bold: FontMetrics;
  readonly italic: FontMetrics;
  readonly boldItalic: FontMetrics;
}

/** A `FontVariation` of the default theme sets no spacing, and takes none from its base (`font.cpp:3131`). */
function defaultStyleFace(defaultFace: FontMetrics, variation: GlyphVariation): FontMetrics {
  const unspaced = withReportedSpacing(withSpacing(defaultFace, NO_FACE_SPACING), NO_SPACING);
  return withVariation(unspaced, variation);
}

/** A style no run uses keeps the normal face, so its font never loads. A painter reads these each render. */
export function resolveRichTextFaces(n: SolveNode, inUse: RichTextStylesInUse): RichTextFaces {
  const normal = resolveNodeFontMetrics(n, RICH_TEXT_LABEL_NORMAL_FONT_KEY);
  const styled = (
    isUsed: boolean,
    key: string,
    synthesise: (defaultFace: FontMetrics) => FontMetrics
  ): FontMetrics => (isUsed ? resolveNodeFontMetricsOr(n, key, synthesise) : normal);
  return {
    normal,
    bold: styled(inUse.bold, RICH_TEXT_LABEL_BOLD_FONT_KEY, (base) =>
      defaultStyleFace(base, { embolden: RICH_TEXT_LABEL_BOLD_EMBOLDEN })
    ),
    italic: styled(inUse.italic, ITALICS_FONT_KEY, (base) =>
      defaultStyleFace(base, { skew: RICH_TEXT_LABEL_ITALIC_SKEW })
    ),
    boldItalic: styled(inUse.boldItalic, BOLD_ITALICS_FONT_KEY, (base) =>
      defaultStyleFace(base, { embolden: RICH_TEXT_LABEL_BOLD_EMBOLDEN, skew: RICH_TEXT_LABEL_ITALIC_SKEW })
    ),
  };
}

export function richTextStylesInUse(styles: readonly TextStyle[]): RichTextStylesInUse {
  const uses = (isBold: boolean, isItalic: boolean) =>
    styles.some((style) => style.bold === isBold && style.italic === isItalic);
  return { bold: uses(true, false), italic: uses(false, true), boldItalic: uses(true, true) };
}

/** The face of a run with these `[b]` and `[i]` states (`_find_font`, `rich_text_label.cpp:3239-3296`). */
export function faceOfStyle(faces: RichTextFaces, style: TextStyle): FontMetrics {
  if (style.bold) return style.italic ? faces.boldItalic : faces.bold;
  return style.italic ? faces.italic : faces.normal;
}
