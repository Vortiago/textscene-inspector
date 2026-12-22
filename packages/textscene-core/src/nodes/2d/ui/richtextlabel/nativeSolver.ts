/**
 * RichTextLabel's native (WebGL canvas) solve: `get_minimum_size` (`scene/gui/rich_text_label.cpp:8036-8047`)
 * over `get_content_height` and `get_content_width` (`:7491-7522`), the table's
 * `RichTextLabel` theme keys, and the styled-run layout the painter draws.
 * Pure math, no THREE or React.
 *
 * Portions ported from Godot Engine (MIT).
 * Copyright (c) 2014-present Godot Engine contributors.
 * Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 * See THIRD-PARTY-NOTICES.md.
 */
import { RICH_TEXT_LABEL_STYLE_FONT_SIZE_KEYS } from '../../../../godot/scene/richTextLabel.js';
import type { TscnNode } from '../../../../parser/types';
import { perObject } from '@textscene/utils/perObject';
import type {
  MinimumSizeFn,
  SolveContext,
  TextureSlotRequest,
  TextureSlotsFn,
} from '../../../../r3f/controls/native/solverRegistry';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import { requiredThemeItem } from '../../../../r3f/controls/native/themeItems';
import { contentMarginSize } from '../../../../r3f/controls/native/styleBoxFlat';
import { richTextLabelStyleBox, richTextLabelTextRect, richTextWrapWidthPx } from './textRect';
import {
  clampAutowrapMode,
  shapeText,
  hasFiniteWidth,
  shapedTextSizeWidthPx,
  soloLineLayout,
  startsParagraph,
  type GlyphPlacement,
  type ShapeTextOptions,
  type TextLayoutResult,
  type TextLineLayout,
} from '../../../../r3f/controls/native/text/textLayout';
import { shapedLineHeightPx, type LineExtentPx } from '../../../../r3f/controls/native/text/lineExtent';
import { justifyParagraphs } from '../../../../r3f/controls/native/text/textJustify';
import { faceOfStyle, resolveRichTextFaces, richTextStylesInUse, type RichTextFaces } from './styleFaces';
import {
  resolveTextOutline,
  resolveTextTheme,
  type ResolvedTextTheme,
  type TextOutlineTheme,
  type TextThemeKeys,
} from '../../../../r3f/controls/native/textTheme';
import {
  getFontTabStopsPx,
  withVariation,
  type FontMetrics,
  type UnderlinePx,
} from '../../../../r3f/controls/native/text/fontMetrics';
import { NO_UNDERLINE_PX } from '../../../../r3f/controls/native/text/paragraphUnderline';
import { resolveNodeFontSizePx } from '../../../../r3f/controls/native/text/resolveNodeFontMetrics';
import type { RichTextLabelProperties } from './types';
import {
  hasOpenTag,
  lastTagValue,
  foldCrLf,
  parseBBCodeRuns,
  resolveBBColor,
  type OpenBBCodeTag,
  type ParsedImageAlignment,
  type ParsedImageRegion,
  type ParsedImgTag,
  type ParsedRuleTag,
} from './bbcode';
import type { Vector2 } from '../../../../godot/math/vector';
import type { Rgba } from '../../../../godot/math/math';
import { AutowrapMode } from '../../../../godot/text/textServerEnums';
import { HorizontalAlignment, VerticalAlignment } from '../../../../godot/math/alignment';
import {
  controlBidiOptions,
  isDrawnRtl,
  type TextBidiOptions,
} from '../../../../r3f/controls/native/text/textBidiOptions';
import {
  paragraphAlignment,
  paragraphBidiOptions,
  paragraphJustificationFlags,
  paragraphTabStopsPx,
} from './paragraph';
import {
  countedLayoutForReveal,
  isPrefixShown,
  revealedGlyphs,
  type RichTextReveal,
} from './visibleCharacters';
import { tagFontSizePx, tagOutline } from './runStyle';
import { paragraphListings, runListing, type ParagraphListing, type RunListing } from './listing';
import { countAtOrBelow } from '../../../../utils/countAtOrBelow';
import { coveredPixelRange } from '../../../../utils/coveredPixelRange';
import {
  RICH_TEXT_LABEL_OBJECT_CHAR,
  RICH_TEXT_LABEL_DEFAULT_TAB_SIZE,
} from '../../../../godot/scene/richTextLabel';

/** RichTextLabel reads `theme_override_font_sizes/normal_font_size` and `theme_override_colors/default_color`, not Label's `font_size` and `font_color`. */
const RICH_TEXT_LABEL_THEME_KEYS: TextThemeKeys = {
  sizeKey: 'normal_font_size',
  colorKey: 'default_color',
};

/** `rich_text_label.h:557`: `TextServer::AutowrapMode autowrap_mode = TextServer::AUTOWRAP_WORD_SMART;`, unlike Label's OFF (`label.h`). */
export const RICH_TEXT_LABEL_DEFAULT_AUTOWRAP = AutowrapMode.AUTOWRAP_WORD_SMART;

/** This node's font size and colour: its overrides, else the ancestor Theme chain, else the default theme table. */
export function richTextLabelTextTheme(n: SolveNode, props: RichTextLabelProperties): ResolvedTextTheme {
  return resolveTextTheme(n, props, RICH_TEXT_LABEL_THEME_KEYS);
}

// ── [img]: its size, and its width through the shared shaper ──

/**
 * `RichTextLabel::_get_image_size` (`rich_text_label.cpp:4120-4155`). Three
 * branches read the texture's natural size, `SolveNode.textureSlots[path]`.
 * `null` means it cannot be sized yet, and the caller drops the run rather
 * than reserve a wrong box.
 */
function imageSizePx(
  widthPx: number,
  heightPx: number,
  region: ParsedImageRegion | undefined,
  naturalSize?: Vector2 | null
): Vector2 | null {
  const hasRegion = region !== undefined && region.w > 0 && region.h > 0; // Rect2::has_area().
  // `add_image` refuses an image that is zero on a side (:4211-4212).
  const image = naturalSize && naturalSize.x !== 0 && naturalSize.y !== 0 ? naturalSize : null;
  if (widthPx > 0) {
    if (heightPx > 0) return { x: widthPx, y: heightPx };
    if (hasRegion) return { x: widthPx, y: (region!.h * widthPx) / region!.w };
    // The texture's own aspect is integer arithmetic, a region's is not (:4131-4133,4142-4144).
    if (image) return { x: widthPx, y: Math.trunc((image.y * widthPx) / image.x) };
    return null;
  }
  if (heightPx > 0) {
    if (hasRegion) return { x: (region!.w * heightPx) / region!.h, y: heightPx };
    if (image) return { x: Math.trunc((image.x * heightPx) / image.y), y: heightPx };
    return null;
  }
  if (hasRegion) return { x: region!.w, y: region!.h };
  return image;
}

/**
 * Whether `_get_image_size` reads `p_image->get_width()`/`get_height()`: never
 * with a `region=`, and never with both dimensions authored. A percent
 * dimension counts as authored.
 */
function imageNeedsNaturalSize(tag: ParsedImgTag): boolean {
  const hasRegion = tag.region !== undefined && tag.region.w > 0 && tag.region.h > 0;
  if (hasRegion) return false;
  return !(tag.width > 0 && tag.height > 0);
}

/**
 * The `[img]` refs whose natural size this node's BBCode needs, keyed by the
 * raw ref that `styledTextRuns` reads back.
 */
export const richTextLabelTextureSlots: TextureSlotsFn = (node: TscnNode) => {
  const props = node.properties as RichTextLabelProperties;
  if (!props.bbcodeEnabled || !props.text) return [];
  const seen = new Set<string>();
  const requests: TextureSlotRequest[] = [];
  for (const run of parseBBCodeRuns(props.text)) {
    const tag = run.image;
    if (!tag || !tag.path || seen.has(tag.path) || !imageNeedsNaturalSize(tag)) continue;
    seen.add(tag.path);
    requests.push({ key: tag.path, ref: tag.path });
  }
  return requests;
};

/**
 * `width_in_percent` and `height_in_percent` (`rich_text_label.cpp:503-506`)
 * both scale against the paragraph width, never its height. `boxWidthPx` is
 * `undefined` on the first solve pass, and a percent dimension is then 0.
 */
function resolveImageDimension(amount: number, inPercent: boolean, boxWidthPx: number | undefined): number {
  if (!inPercent) return amount;
  if (boxWidthPx === undefined) return 0;
  // `_get_image_size` takes `int p_width` and `int p_height` (`rich_text_label.h:741`).
  return Math.trunc((boxWidthPx * amount) / 100);
}

/** The default `horizontal_rule` icon is a 2 x 2 white image. */
const RULE_TEXTURE_SIZE_PX: Vector2 = { x: 2, y: 2 };

/** `add_hr` makes an `ItemImage` of the `horizontal_rule` icon, centred on the text (`:4180-4184`). */
const RULE_ALIGNMENT: ParsedImageAlignment = { imagePoint: 'center', textPoint: 'center' };

/**
 * The `ResolvedImageRun` of an `[hr]`, sized as an image of the 2 x 2 icon. Its colour is
 * `Color::from_string(color_option->value, theme_cache.default_color)` (`:5967-5971`).
 */
function resolveRule(
  rule: ParsedRuleTag,
  boxWidthPx: number | undefined,
  defaultColor: Rgba
): ResolvedImageRun {
  const sizePx = imageSizePx(
    resolveImageDimension(rule.width, rule.widthInPercent, boxWidthPx),
    resolveImageDimension(rule.height, rule.heightInPercent, boxWidthPx),
    undefined,
    RULE_TEXTURE_SIZE_PX
  )!;
  const spec: ParsedImgTag = {
    path: '',
    width: rule.width,
    height: rule.height,
    widthInPercent: rule.widthInPercent,
    heightInPercent: rule.heightInPercent,
    color: rule.colorOption === undefined ? defaultColor : resolveBBColor(rule.colorOption, defaultColor),
    pad: false,
    tooltip: '',
    altText: '',
    alignment: RULE_ALIGNMENT,
    solid: true,
  };
  return { spec, sizePx };
}

/**
 * `InlineAlignment` (`core/math/math_defs.h:94-113`) against the line's
 * text-only ascent and descent, as `TextServerAdvanced::_realign`
 * (`modules/text_server_adv/text_server_adv.cpp:5189-5254`). Returns the
 * image's top edge, baseline-relative and down-positive.
 */
function imageBaselineOffsetPx(
  textAscentPx: number,
  textDescentPx: number,
  imageHeightPx: number,
  alignment: ParsedImageAlignment
): number {
  let y: number;
  switch (alignment.textPoint) {
    case 'top':
      y = -textAscentPx;
      break;
    case 'center':
      y = (-textAscentPx + textDescentPx) / 2;
      break;
    case 'baseline':
      y = 0;
      break;
    case 'bottom':
    default:
      y = textDescentPx;
      break;
  }
  switch (alignment.imagePoint) {
    case 'bottom':
      y -= imageHeightPx;
      break;
    case 'center':
      y -= imageHeightPx / 2;
      break;
    case 'top':
    default:
      break; // `INLINE_ALIGNMENT_TOP_TO` is 0.
  }
  return y;
}

/**
 * An `[img]`'s resolved draw box. `sizePx` is never `null`: `styledTextRuns`
 * drops an image `imageSizePx` cannot size, as Godot does when
 * `ResourceLoader::load` fails.
 */
interface ResolvedImageRun {
  spec: ParsedImgTag;
  sizePx: Vector2;
}

/** The advance is the image width as font size, rounded to 1/64px (`text_server_adv.cpp:7370-7383`). */
const imageObjectFontMetrics = perObject(wrapForImageObject);

const isImageObject = (ch: string): boolean => ch === RICH_TEXT_LABEL_OBJECT_CHAR;

/**
 * One wrapper per face, so `shapeText` sees the same face on every call and its memo keeps hits. An
 * image has no outline, so it draws in the face with its outlines and no variation: no embolden,
 * skew or instance advance replaces the image width.
 */
function wrapForImageObject(base: FontMetrics): FontMetrics {
  // A fractional width skips the whole-pixel round, and the size change at each
  // edge resets the remainder and kerning, as a separate shaped run would.
  // `Object.create` keeps the rest of the face live.
  const plain = withVariation(base, {});
  return Object.create(plain, {
    hasGlyph: {
      value(ch: string): boolean {
        return isImageObject(ch) || plain.hasGlyph(ch);
      },
    },
    drawsApart: { value: isImageObject },
    getGlyphAdvanceUnits: {
      value(ch: string): number | null {
        if (isImageObject(ch)) return plain.unitsPerEm;
        return plain.getGlyphAdvanceUnits(ch);
      },
    },
    getKerningAdjustmentUnits: {
      value(a: string, b: string): number {
        if (isImageObject(a) || isImageObject(b)) return 0;
        return plain.getKerningAdjustmentUnits(a, b);
      },
    },
  });
}

/**
 * `get_content_width` (`rich_text_label.cpp:7513-7518`): the widest paragraph, its inset plus its
 * ceiled width, truncated into the `int` the function keeps.
 */
function contentWidthPx(layout: TextLayoutResult): number {
  let widestPx = 0;
  for (const line of layout.lines.filter(hasFiniteWidth)) {
    widestPx = Math.max(widestPx, Math.trunc((line.indentPx ?? 0) + shapedTextSizeWidthPx(line.widthPx)));
  }
  return widestPx;
}

/** `sb_min_size` plus the text (`rich_text_label.cpp:8036-8047`). */
export const richTextLabelMinimumSize: MinimumSizeFn = (n, ctx) => {
  const boxSize = contentMarginSize(richTextLabelStyleBox(n));
  const { x, y } = richTextMinimumSize(n, ctx);
  return { x: x + boxSize.x, y: y + boxSize.y };
};

/** The minimum size of the text alone. */
function richTextMinimumSize(n: SolveNode, ctx: SolveContext): Vector2 {
  const props = n.node.properties as RichTextLabelProperties;
  const autowrapMode = clampAutowrapMode(props.autowrapMode, RICH_TEXT_LABEL_DEFAULT_AUTOWRAP);
  const wraps = autowrapMode !== AutowrapMode.AUTOWRAP_OFF;

  if (!props.fitContent) {
    return wraps ? { x: 1, y: 0 } : { x: 0, y: 0 };
  }

  // Read whatever the autowrap: a `%`-form `[img]` resolves against the
  // paragraph width, `undefined` on the first pass.
  const tentativeRect = ctx.tentativeRect?.(n);
  const availableWidthPx =
    tentativeRect && richTextWrapWidthPx(richTextLabelTextRect(richTextLabelStyleBox(n), tentativeRect), 0);
  const { fontSizePx, color } = richTextLabelTextTheme(n, props);
  const runs = styledTextRuns(n, props, color, fontSizePx, availableWidthPx);
  const text = plainTextOf(runs);

  const separations = richTextSeparations(n);
  if (text.length === 0) {
    return { x: wraps ? 1 : 0, y: emptyTextHeightPx(separations) };
  }

  // No text engine, no measurement. `shapeRichText` shapes directly, since per-character sizes
  // and faces do not fit `TextMeasurer`.
  if (!ctx.measureText) return { x: 0, y: 0 };

  // The first pass has no `tentativeRect`, as before Godot's first resize (`rich_text_label.cpp:3873,3880`).
  const wrapWidthPx = wraps ? availableWidthPx : undefined;
  const layout = shapeRichText(runs, resolveRichTextFaces(n, richTextStylesInUse(runs)), {
    fontSizePx,
    boxWidthPx: wrapWidthPx ?? 0,
    autowrapMode: wrapWidthPx === undefined ? AutowrapMode.AUTOWRAP_OFF : autowrapMode,
    tabSize: props.tabSize,
    autowrapTrimFlags: props.autowrapTrimFlags,
    localizeNumeralSystem: props.localizeNumeralSystem,
    ...separations,
  });
  const measured = {
    // `get_content_width` maxes `TS->shaped_text_get_size(lines_rid[i])`
    // (`text_paragraph.cpp:601-608`): the ceiled extent.
    x: contentWidthPx(layout),
    y: richTextContentHeightPx(runs, layout),
  };

  if (wraps) {
    return { x: 1, y: measured.y };
  }
  return { x: measured.x, y: measured.y };
}

// ── Draw time: BBCode to styled runs to per-line placements ──

/** One styled run of the plain text, with what `[b]`/`[i]`/`[u]`/`[color]` resolve to. */
export interface StyledTextRun {
  text: string;
  bold: boolean;
  italic: boolean;
  /** `[u]` open on the tag stack (`rich_text_label.cpp:4677`'s `push_underline`), drawn by `underlineRectPx`. */
  underline: boolean;
  color: Rgba;
  /** This run's font size, px (`resolveRunFontSizePx`): `normal_font_size` for a plain run. */
  fontSizePx: number;
  /** The run's outline: the innermost `[outline_size]` and `[outline_color]`, else the theme's (`_find_outline_size`, `rich_text_label.cpp:3326`; `_find_outline_color`, `:3575`). */
  outline: TextOutlineTheme;
  /** The paragraph's `HorizontalAlignment` (`paragraphAlignment`). */
  alignment: number;
  /** `BBCodeRun.implicitBreaks`: the newlines in `text` that Godot counts no character for. */
  implicitBreaks?: number[];
  /** The paragraph's direction, language and override (`paragraphBidiOptions`), INHERITED resolved. */
  bidi: TextBidiOptions;
  /** Set only on a run inside an `[indent]`, `[ul]` or `[ol]` (`listing.ts`). */
  listing?: RunListing;
  /** The paragraph's `JustificationFlag` bits (`paragraphJustificationFlags`). */
  justificationFlags: number;
  /** The paragraph's tab stops, px (`paragraphTabStopsPx`). Empty falls to `tab_size`. */
  tabStopsPx: readonly number[];
  /** Set only on the `\n` run that ends a line of no height (`BBCodeRun.zeroHeightBreak`). */
  zeroHeightBreak?: true;
  /**
   * Set only on the `[img]` placeholder run. There `fontSizePx` carries
   * `sizePx.x` (`imageObjectFontMetrics`), so check this field first.
   */
  image?: ResolvedImageRun;
}

/** A styled run's font size before any `[font_size]`: its style key through the Theme walk (`:658-666`). */
function resolveRunFontSizePx(
  bold: boolean,
  italic: boolean,
  props: RichTextLabelProperties,
  normalFontSizePx: number,
  n: SolveNode,
  cache: Map<string, number>
): number {
  if (!bold && !italic) return normalFontSizePx;
  const key =
    bold && italic
      ? RICH_TEXT_LABEL_STYLE_FONT_SIZE_KEYS.boldItalic
      : bold
        ? RICH_TEXT_LABEL_STYLE_FONT_SIZE_KEYS.bold
        : RICH_TEXT_LABEL_STYLE_FONT_SIZE_KEYS.italic;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const resolved = resolveNodeFontSizePx(n, key, props.themeOverrideFontSizes?.[key]);
  cache.set(key, resolved);
  return resolved;
}

/** An `[img]` run's resolved size and spec, or `undefined` while its texture cannot size it. */
function resolveImage(
  spec: ParsedImgTag,
  n: SolveNode,
  boxWidthPx: number | undefined
): ResolvedImageRun | undefined {
  const widthPx = resolveImageDimension(spec.width, spec.widthInPercent, boxWidthPx);
  const heightPx = resolveImageDimension(spec.height, spec.heightInPercent, boxWidthPx);
  const sizePx = imageSizePx(widthPx, heightPx, spec.region, n.textureSlots[spec.path]);
  return sizePx ? { spec, sizePx } : undefined;
}

/**
 * Splits `props.text` into styled runs. Without `bbcode_enabled` it is one
 * literal run. `[b]` and `[i]` combine when nested (`rich_text_label.cpp:5452-5471`),
 * `[u]` combines with both, and the innermost `[color=...]` wins. `boxWidthPx`
 * sizes a `%`-form `[img]`, `undefined` on the first solve pass.
 */
export function styledTextRuns(
  n: SolveNode,
  props: RichTextLabelProperties,
  defaultColor: Rgba,
  normalFontSizePx: number,
  boxWidthPx?: number
): StyledTextRun[] {
  const raw = props.text ?? '';
  const themeOutline = resolveTextOutline(n);
  if (!props.bbcodeEnabled) {
    return raw.length === 0
      ? []
      : [
          {
            text: foldCrLf(raw),
            bold: false,
            italic: false,
            underline: false,
            color: defaultColor,
            fontSizePx: normalFontSizePx,
            outline: themeOutline,
            alignment: paragraphAlignment([], props.horizontalAlignment),
            bidi: controlBidiOptions(props, n),
            ...paragraphShapeOptions([], props),
          },
        ];
  }

  // One Theme walk per style key, however many spans the paragraph has.
  const runFontSizeCache = new Map<string, number>();
  const fontSizePxOf = (bold: boolean, italic: boolean): number =>
    resolveRunFontSizePx(bold, italic, props, normalFontSizePx, n, runFontSizeCache);
  const styled: StyledTextRun[] = [];
  for (const run of parseBBCodeRuns(raw)) {
    const listing = runListing({
      tags: run.tags,
      startTags: run.startTags,
      openedAtStart: run.openedAtStart,
      defaultColor,
      themeOutline,
      fontSizePxOf,
    });
    const image = run.rule
      ? resolveRule(run.rule, boxWidthPx, defaultColor)
      : run.image && resolveImage(run.image, n, boxWidthPx);
    if (run.rule || run.image) {
      // An image that cannot be sized yet is dropped, as a failed load is in Godot.
      if (!image) continue;
      styled.push({
        text: run.text,
        bold: false,
        italic: false,
        underline: false,
        color: image.spec.color,
        // Carries the object width: `imageObjectFontMetrics`.
        fontSizePx: image.sizePx.x,
        outline: themeOutline,
        alignment: paragraphAlignment(run.tags, props.horizontalAlignment),
        bidi: paragraphBidiOptions(run.tags, props, n),
        listing,
        ...paragraphShapeOptions(run.tags, props),
        image,
      });
      continue;
    }
    if (run.text.length === 0) continue;
    const colorValue = lastTagValue(run.tags, 'color');
    const bold = hasOpenTag(run.tags, 'b');
    const italic = hasOpenTag(run.tags, 'i');
    styled.push({
      text: run.text,
      bold,
      italic,
      underline: hasOpenTag(run.tags, 'u'),
      color: colorValue !== undefined ? resolveBBColor(colorValue, defaultColor) : defaultColor,
      // `_shape_line` reads the size item after the font item (`rich_text_label.cpp:639-641`).
      fontSizePx: tagFontSizePx(run.tags) ?? fontSizePxOf(bold, italic),
      outline: tagOutline(run.tags, themeOutline, defaultColor),
      alignment: paragraphAlignment(run.tags, props.horizontalAlignment),
      bidi: paragraphBidiOptions(run.tags, props, n),
      listing,
      ...paragraphShapeOptions(run.tags, props),
      zeroHeightBreak: run.zeroHeightBreak,
      implicitBreaks: run.implicitBreaks,
    });
  }
  return styled;
}

/** Whether the runs change with the box width: an `[img]` or `[hr]` sized in percent (`_get_image_size`). */
export function runsReadBoxWidth(runs: readonly StyledTextRun[]): boolean {
  return runs.some((run) => run.image && (run.image.spec.widthInPercent || run.image.spec.heightInPercent));
}

/** The justification flags and tab stops of the paragraph the tags open on. */
function paragraphShapeOptions(
  tags: readonly OpenBBCodeTag[],
  props: RichTextLabelProperties
): Pick<StyledTextRun, 'justificationFlags' | 'tabStopsPx'> {
  return {
    justificationFlags: paragraphJustificationFlags(tags, props.justificationFlags),
    tabStopsPx: paragraphTabStopsPx(tags, props.tabStopsPx ?? []),
  };
}

/** The text the runs draw, without their tags. */
function plainTextOf(styledRuns: readonly StyledTextRun[]): string {
  return styledRuns.map((run) => run.text).join('');
}

/**
 * One value per character of the concatenated text of `styledRuns`, the shape `shapeText`'s
 * per-character options take. An index past the end takes the last character's value.
 */
function perCharacter<T>(
  styledRuns: readonly StyledTextRun[],
  valueOf: (run: StyledTextRun) => T
): (charIndex: number) => T | undefined {
  const values: T[] = [];
  for (const run of styledRuns) {
    const value = valueOf(run);
    for (let i = 0; i < run.text.length; i++) values.push(value);
  }
  return (charIndex) => (charIndex < values.length ? values[charIndex] : values.at(-1));
}

/** The per-character `fontSizePxAt` for `shapeText`. 0 for no runs. */
function fontSizePxAtFromRuns(styledRuns: readonly StyledTextRun[]): (charIndex: number) => number {
  const sizeAt = perCharacter(styledRuns, (run) => run.fontSizePx);
  return (charIndex) => sizeAt(charIndex) ?? 0;
}

/**
 * The per-character `fontMetricsAt` for `shapeText`: each character takes the face of its run
 * (`faceOfStyle`), and an `[img]` placeholder the normal face with the image's advance
 * (`imageObjectFontMetrics`). Past the end, and for no runs, it is the last run's face and the
 * normal one.
 */
function fontMetricsAtFromRuns(
  styledRuns: readonly StyledTextRun[],
  faces: RichTextFaces
): (charIndex: number) => FontMetrics {
  const faceAt = perCharacter(styledRuns, (run) =>
    run.image ? imageObjectFontMetrics(faces.normal) : faceOfStyle(faces, run)
  );
  return (charIndex) => faceAt(charIndex) ?? faces.normal;
}

/** The per-character `spanAt` for `shapeText`: the index of each character's run, which Godot shapes apart. */
function spanAtFromRuns(styledRuns: readonly StyledTextRun[]): (charIndex: number) => number {
  const indexOfRun = new Map(styledRuns.map((run, index) => [run, index]));
  const spanAt = perCharacter(styledRuns, (run) => indexOfRun.get(run)!);
  return (charIndex) => spanAt(charIndex) ?? 0;
}

/** The run a character of the concatenated text is in (`runAtFromRuns`). */
type RunAt = (charIndex: number) => StyledTextRun | undefined;

/**
 * The run a character of the concatenated text is in, found by its start among the runs' starts: a
 * lookup once per paragraph or line needs no table as long as the text. Past the end it is the last
 * run, and undefined for no runs.
 */
function runAtFromRuns(styledRuns: readonly StyledTextRun[]): RunAt {
  // An empty run holds no character, so only the others take part.
  const runs = styledRuns.filter((run) => run.text.length > 0);
  const starts: number[] = [];
  let start = 0;
  for (const run of runs) {
    starts.push(start);
    start += run.text.length;
  }
  return (charIndex) => runs[Math.max(0, countAtOrBelow(starts, charIndex) - 1)];
}

/**
 * The per-paragraph `paragraphBidiAt` for `shapeText`: each paragraph takes the options of the run
 * its first character is in, as a line reads them from its first item (`rich_text_label.cpp:598-599`).
 */
function paragraphBidiAtFromRuns(runAt: RunAt): (paragraphStart: number) => TextBidiOptions {
  return (paragraphStart) => runAt(paragraphStart)?.bidi ?? {};
}

/**
 * The per-paragraph `tabStopsPxAt` for `shapeText`: each paragraph takes the stops of the run it
 * starts in, and a paragraph with none takes `defaultStopsPx`.
 */
function tabStopsPxAtFromRuns(
  runAt: RunAt,
  defaultStopsPx: readonly number[]
): (paragraphStart: number) => readonly number[] {
  return (paragraphStart) => {
    const stopsPx = runAt(paragraphStart)?.tabStopsPx ?? [];
    return stopsPx.length > 0 ? stopsPx : defaultStopsPx;
  };
}

/** The shaped text, and the inset and marker of each paragraph that sits in an indent or a list. */
export interface RichTextLayout extends TextLayoutResult {
  paragraphSeparationPx: number;
  listings?: ReadonlyMap<number, ParagraphListing>;
}

/** The theme constants that follow each line and each paragraph. */
interface RichTextSeparations {
  lineSeparationPx: number;
  paragraphSeparationPx: number;
}

export function richTextSeparations(n: Pick<SolveNode, 'constants'>): RichTextSeparations {
  return {
    lineSeparationPx: requiredThemeItem(n.constants, 'line_separation'),
    paragraphSeparationPx: requiredThemeItem(n.constants, 'paragraph_separation'),
  };
}

/** What `shapeRichText` takes from the control: its box, and the values that shape the text. */
interface RichTextShapeOptions
  extends
    Pick<ShapeTextOptions, 'fontSizePx' | 'boxWidthPx' | 'autowrapMode'>,
    Pick<RichTextLabelProperties, 'tabSize' | 'autowrapTrimFlags' | 'localizeNumeralSystem'>,
    RichTextSeparations {}

/**
 * Shapes the whole paragraph once, each character at the size and in the face of its run, so line
 * breaks see the full width. The solve and the painter both call it, so measure and paint wrap alike.
 */
export function shapeRichText(
  styledRuns: readonly StyledTextRun[],
  faces: RichTextFaces,
  options: RichTextShapeOptions
): RichTextLayout {
  const { fontSizePx, boxWidthPx, autowrapMode, autowrapTrimFlags, paragraphSeparationPx } = options;
  const tabSize = options.tabSize ?? RICH_TEXT_LABEL_DEFAULT_TAB_SIZE;
  const runAt = runAtFromRuns(styledRuns);
  const listings = paragraphListings(styledRuns, {
    faces,
    tabSize,
    localizeNumeralSystem: options.localizeNumeralSystem,
  });
  const layout = shapeText(plainTextOf(styledRuns), {
    fontSizePx,
    boxWidthPx,
    autowrapMode,
    lineSpacingPx: options.lineSeparationPx,
    fontSizePxAt: fontSizePxAtFromRuns(styledRuns),
    fontMetricsAt: fontMetricsAtFromRuns(styledRuns, faces),
    spanAt: spanAtFromRuns(styledRuns),
    fontMetrics: faces.normal,
    tabStopsPxAt: tabStopsPxAtFromRuns(runAt, getFontTabStopsPx(faces.normal, tabSize, fontSizePx)),
    autowrapTrimFlags,
    paragraphSeparator: '\n',
    terminateLastParagraph: false,
    paragraphBidiAt: paragraphBidiAtFromRuns(runAt),
    paragraphIndentPx: (paragraphStart) => listings.get(paragraphStart)?.indentPx ?? 0,
  });
  return { ...layout, paragraphSeparationPx, listings: listings.size > 0 ? listings : undefined };
}

/**
 * `underline_alpha`, a percentage. Without `[u=color]`, which this subset lacks, `rich_text_label.cpp:1237`
 * draws the run's font colour with `.a *= underline_alpha / 100.0`.
 */
export function richTextLabelUnderlineAlpha(n: SolveNode): number {
  return requiredThemeItem(n.constants, 'underline_alpha') / 100;
}

/** An `[img]`'s draw geometry in its line: `_draw_line`'s `ITEM_IMAGE` arm (`rich_text_label.cpp:1090-1102`). */
export interface RichTextImagePlacement {
  spec: ParsedImgTag;
  /** Left edge in line-relative pen space: the placeholder glyph's `x`, already `sd->objects[key].rect.position.x`. */
  xPx: number;
  /** Top edge from the line top: `lineAscentPx + imageBaselineOffsetPx(...)` (`rich_text_label.cpp:1055`'s `off.y += l_ascent`, then `_realign`'s `rect.position.y`). */
  yPx: number;
  widthPx: number;
  heightPx: number;
}

/** One line and style run for one `<OutlinedTextRun>`, or an `[img]` when `image` is set, which leaves the text fields unused. */
export interface RichTextRunPlacement {
  lineIndex: number;
  /** The line's top from the control's top: `RichTextLineMetrics.topPx` plus the `vertical_alignment` shift (`richTextVerticalOffsets`). */
  lineTopPx: number;
  /** The line's left offset, per line since each aligns by its own width (`richTextHorizontalOffsetPx`). */
  lineOffsetXPx: number;
  /** The paragraph's underline position and thickness for an `[u]` run, else null. */
  underline: UnderlinePx | null;
  color: Rgba;
  /** The run's outline ring, in the run's own colour space before the control tint: its size and colour. */
  outline: TextOutlineTheme;
  /** The run's font size, px, for its glyphs. The baseline is the line's: `layout.lines[0].ascentPx`. */
  fontSizePx: number;
  /** A single-line layout of only this run's glyphs from the line. */
  layout: TextLayoutResult;
  /** Where `layout`'s x 0 sits from the text origin: the marker's place, or 0 for a run of the line. */
  layoutXPx: number;
  image?: RichTextImagePlacement;
}

/**
 * Takes the face of the run's first glyph, since `TextRun` picks the painter, and the shear, from
 * `layout.fontMetrics`. The run keeps its line's extent, images folded in: the ascent applies once
 * per line (`rich_text_label.cpp:1055`'s `off.y += l_ascent`), so mixed sizes share it, and
 * `soloLineLayout` grows the raster from it to the deepest descent of the run's faces.
 */
function soloRunLayout(
  segment: RunLineSegment,
  parentLayout: TextLayoutResult,
  { ascentPx, descentPx }: LineExtentPx,
  linePen: LinePen
): TextLayoutResult {
  const { text } = segment;
  const glyphs = segment.glyphs.map((glyph) => ({
    ...glyph,
    x: glyph.x + linePen.offsetXPx,
    linePenPx: linePen.pensPx.get(glyph)!,
  }));
  // The right edge from the text origin: a raster sized to the run's own span would clip it mid-line.
  const lastGlyph = glyphs.at(-1);
  const widthPx = lastGlyph ? lastGlyph.x + lastGlyph.advance : 0;
  return soloLineLayout(
    { text, glyphs, widthPx, paragraphIndex: 0, ascentPx, descentPx },
    parentLayout,
    // A segment holds a glyph at least. `faceLayouts` splits off a glyph of another face.
    glyphs[0]!.fontMetrics
  );
}

/** A line's offset from the text origin, and the 32-bit pen Godot sums from it to each glyph. */
interface LinePen {
  offsetXPx: number;
  pensPx: ReadonlyMap<GlyphPlacement, number>;
}

/** `off_step` starts at the line offset and adds each glyph's advance (`rich_text_label.cpp:1155,1508`). */
function linePenOf(line: TextLineLayout, offsetXPx: number): LinePen {
  const pensPx = new Map<GlyphPlacement, number>();
  let pen = Math.fround(offsetXPx);
  for (const glyph of line.glyphs) {
    pensPx.set(glyph, pen);
    pen = Math.fround(pen + Math.fround(glyph.advance));
  }
  return { offsetXPx, pensPx };
}

/** One wrapped line's vertical metrics, recomputed per line (`text_server_adv.cpp:5486-5487`), unlike the underline's. */
interface RichTextLineMetrics {
  /** The line's top from the text's top (`richTextLineTopsPx`). */
  topPx: number;
  /** Baseline offset from `topPx`: the max ascent of this line's fonts and images (`imageBaselineOffsetPx`). */
  ascentPx: number;
  /** The max descent of this line's fonts and images. */
  descentPx: number;
  /** `ascentPx` before images fold in: `_realign` measures each image against it. */
  textAscentPx: number;
  /** `descentPx` before images fold in. */
  textDescentPx: number;
}

/**
 * Per-line top, ascent and descent of a shaped paragraph. `_shape_substr`
 * (`modules/text_server_adv/text_server_adv.cpp:5486-5487`) takes each line's max
 * over its own fonts, and `rich_text_label.cpp:1055`/`:1589` step by them, so
 * mixed sizes make lines of different heights.
 */
function richTextLineMetrics(
  styledRuns: readonly StyledTextRun[],
  layout: RichTextLayout
): RichTextLineMetrics[] {
  return lineMetricsOf(runsByLine(styledRuns)(layout), styledRuns, layout);
}

/** The height the scroll range covers: the last separations always count (`rich_text_label.cpp:555,3825`). */
export function richTextScrollHeightPx(styledRuns: readonly StyledTextRun[], layout: RichTextLayout): number {
  return richTextLineTopsPx(richTextLineMetrics(styledRuns, layout), layout).paragraphEndsPx.at(-1)!;
}

/** The height `fit_content` and `vertical_alignment` take (`rich_text_label.cpp:2606-2612,7498-7503`). */
export function richTextContentHeightPx(
  styledRuns: readonly StyledTextRun[],
  layout: RichTextLayout
): number {
  return contentHeightPx(richTextScrollHeightPx(styledRuns, layout), layout);
}

/** A negative `line_separation` leaves out the last separations, so the last line is not cut. */
function contentHeightPx(
  scrollHeightPx: number,
  { lineSpacingPx, paragraphSeparationPx }: Pick<RichTextLayout, 'lineSpacingPx' | 'paragraphSeparationPx'>
): number {
  if (lineSpacingPx >= 0) return scrollHeightPx;
  return scrollHeightPx - lineSpacingPx - paragraphSeparationPx;
}

/** An empty text still holds one line, of no height (`text_server.cpp:1203-1205`). */
function emptyTextHeightPx({ lineSeparationPx, paragraphSeparationPx }: RichTextSeparations): number {
  const separations = { lineSpacingPx: lineSeparationPx, paragraphSeparationPx };
  return contentHeightPx(lineSeparationPx + paragraphSeparationPx, separations);
}

/** Each line's top, and each paragraph's end, where the next one starts (`rich_text_label.h:195-197`). */
function richTextLineTopsPx(
  lines: readonly Pick<RichTextLineMetrics, 'ascentPx' | 'descentPx'>[],
  layout: RichTextLayout
): { topsPx: number[]; paragraphEndsPx: number[] } {
  const topsPx: number[] = [];
  const paragraphEndsPx: number[] = [];
  let lineTopPx = 0;
  let paragraphEndPx = 0;
  lines.forEach((line, lineIndex) => {
    if (startsParagraph(layout.lines, lineIndex)) {
      if (lineIndex > 0) paragraphEndsPx.push(paragraphEndPx);
      lineTopPx = paragraphEndPx;
      paragraphEndPx += layout.paragraphSeparationPx;
    }
    topsPx.push(lineTopPx);
    // A line steps by its bare extent (`rich_text_label.cpp:970`), and `TextParagraph::get_size` ceils each.
    lineTopPx += line.ascentPx + line.descentPx + layout.lineSpacingPx;
    paragraphEndPx += shapedLineHeightPx(line) + layout.lineSpacingPx;
  });
  paragraphEndsPx.push(paragraphEndPx);
  return { topsPx, paragraphEndsPx };
}

/** The paragraphs with no item, whose line has no height: an empty text is one (measured in Godot 4.6.3). */
function zeroHeightParagraphsOf(styledRuns: readonly StyledTextRun[]): ReadonlySet<number> {
  const paragraphs = new Set<number>();
  const isLastLineEmpty = styledRuns.at(-1)?.text.endsWith('\n') ?? true;
  if (!isLastLineEmpty && !styledRuns.some((run) => run.zeroHeightBreak)) return paragraphs;
  let paragraphIndex = 0;
  for (const run of styledRuns) {
    for (let at = run.text.indexOf('\n'); at >= 0; at = run.text.indexOf('\n', at + 1)) {
      if (run.zeroHeightBreak) paragraphs.add(paragraphIndex);
      paragraphIndex++;
    }
  }
  if (isLastLineEmpty) paragraphs.add(paragraphIndex);
  return paragraphs;
}

function lineMetricsOf(
  perLine: readonly RunLineSegment[][],
  styledRuns: readonly StyledTextRun[],
  layout: RichTextLayout
): RichTextLineMetrics[] {
  const zeroHeightParagraphs = zeroHeightParagraphsOf(styledRuns);

  const extents = perLine.map((segments, lineIndex) => {
    // An empty text buffer has no ascent or descent (measured in Godot 4.6.3).
    if (zeroHeightParagraphs.has(layout.lines[lineIndex]!.paragraphIndex)) {
      return { ascentPx: 0, descentPx: 0, textAscentPx: 0, textDescentPx: 0 };
    }
    // Text first: `_realign` measures every image against these values, and an
    // image adds nothing to them.
    const { ascentPx: textAscentPx, descentPx: textDescentPx } = layout.lines[lineIndex]!;
    let ascentPx = textAscentPx;
    let descentPx = textDescentPx;

    for (const segment of segments) {
      const run = styledRuns[segment.runIndex]!;
      if (!run.image) continue;
      const yOffset = imageBaselineOffsetPx(
        textAscentPx,
        textDescentPx,
        run.image.sizePx.y,
        run.image.spec.alignment
      );
      ascentPx = Math.max(ascentPx, -yOffset);
      descentPx = Math.max(descentPx, yOffset + run.image.sizePx.y);
    }

    return { ascentPx, descentPx, textAscentPx, textDescentPx };
  });
  const { topsPx } = richTextLineTopsPx(extents, layout);
  return extents.map((extent, lineIndex) => ({ topPx: topsPx[lineIndex]!, ...extent }));
}

/** One line's share of one style run. */
interface RunLineSegment {
  /** Index into `styledRuns`. */
  runIndex: number;
  /** The plain (tag-stripped) text these glyphs came from. */
  text: string;
  /** This run's glyphs from that line, `x` already line-relative. */
  glyphs: GlyphPlacement[];
}

/** The segment's glyphs that `revealed` keeps, or null when it keeps none. */
function withGlyphs(segment: RunLineSegment, revealed: ReadonlySet<GlyphPlacement>): RunLineSegment | null {
  const glyphs = segment.glyphs.filter((glyph) => revealed.has(glyph));
  if (glyphs.length === segment.glyphs.length) return segment;
  if (glyphs.length === 0) return null;
  return { ...segment, glyphs, text: glyphs.map((glyph) => glyph.char).join('') };
}

/** Each layout's split into style runs: a label with no FILL paragraph reads one for height and placement. */
const runsByLine = perObject((styledRuns: readonly StyledTextRun[]) =>
  perObject((layout: TextLayoutResult): readonly RunLineSegment[][] =>
    attributeRunsToLines(styledRuns, layout)
  )
);

/**
 * Splits each shaped line back into its style runs by each glyph's `sourceIndex`. `shapeText`
 * shapes the whole text once so line breaks see its full width, and this split is not a Godot
 * port. It also tells which font sizes land on each line.
 */
function attributeRunsToLines(
  styledRuns: readonly StyledTextRun[],
  layout: TextLayoutResult
): RunLineSegment[][] {
  const charRunIndex: number[] = [];
  styledRuns.forEach((run, runIdx) => {
    for (let i = 0; i < run.text.length; i++) charRunIndex.push(runIdx);
  });
  // A terminator glyph sits past the last character of its paragraph, on the separator itself.
  const runOf = (glyph: GlyphPlacement): number => charRunIndex[glyph.sourceIndex!] ?? styledRuns.length - 1;

  return layout.lines.map((line) => {
    const segments: RunLineSegment[] = [];
    let start = 0;
    while (start < line.glyphs.length) {
      const runIndex = runOf(line.glyphs[start]!);
      let end = start + 1;
      while (end < line.glyphs.length && runOf(line.glyphs[end]!) === runIndex) end++;
      const glyphs = line.glyphs.slice(start, end);
      segments.push({
        runIndex,
        text: glyphs.map((g) => g.char).join(''),
        glyphs,
      });
      start = end;
    }
    return segments;
  });
}

// ── Paragraph alignment (rich_text_label.cpp, text_paragraph.cpp) ──

const {
  HORIZONTAL_ALIGNMENT_LEFT,
  HORIZONTAL_ALIGNMENT_CENTER,
  HORIZONTAL_ALIGNMENT_RIGHT,
  HORIZONTAL_ALIGNMENT_FILL,
} = HorizontalAlignment;

/**
 * A line's left offset: the arms of `_draw_line` (`rich_text_label.cpp:987-1014`), not
 * `TextParagraph::draw` (`scene/resources/text_paragraph.cpp:989-1023`), whose guards at `:1004`
 * and `:990` it lacks. `isRtl` is the direction the paragraph sets, `text_buf->get_direction()`
 * (`:940`), so an AUTO paragraph stays at the left. An overflowing line hangs off the leading edge,
 * clipped at `:8225`. `lineWidthPx` is ceiled, as `:984` reads it.
 */
function richTextHorizontalOffsetPx(
  lineWidthPx: number,
  boxWidthPx: number,
  alignment: number,
  isRtl: boolean
): number {
  // `_draw_line` takes the width less the scrollbar's and the paragraph's inset, which the caller
  // passes as `boxWidthPx`.
  switch (alignment) {
    case HORIZONTAL_ALIGNMENT_CENTER:
      // Floored as Godot floors the glyph (`text_server_adv.cpp:4084`), which absorbs
      // the `int p_width` (`rich_text_label.h:672,678`) but not the line's ceil
      // (`text_paragraph.cpp:773-779`, `text_server_adv.cpp:7524-7537`). Label
      // truncates instead, a pixel apart on an overflowing line.
      return Math.floor((boxWidthPx - lineWidthPx) / 2);
    case HORIZONTAL_ALIGNMENT_RIGHT:
      return isRtl ? 0 : Math.floor(boxWidthPx - lineWidthPx);
    case HORIZONTAL_ALIGNMENT_LEFT:
    case HORIZONTAL_ALIGNMENT_FILL:
    default:
      return isRtl ? Math.floor(boxWidthPx - lineWidthPx) : 0;
  }
}

/** `vertical_alignment`'s two contributions: a one-off shift of the whole block, and an extra gap between lines under FILL. */
interface RichTextVerticalOffsets {
  /** Added to every line's own top. */
  vbeginPx: number;
  /** Added once per line ABOVE the first (`vsep` in `rich_text_label.cpp:1629`). */
  vsepPx: number;
}

/** Floats, unlike Label's ints, and none for a text as tall as the box (`rich_text_label.cpp:2614-2637`). */
function richTextVerticalOffsets(
  contentHeightPx: number,
  boxHeightPx: number,
  alignment: number | undefined,
  lineCount: number
): RichTextVerticalOffsets {
  const none = { vbeginPx: 0, vsepPx: 0 };
  if (boxHeightPx <= contentHeightPx) return none;

  switch (alignment ?? VerticalAlignment.VERTICAL_ALIGNMENT_TOP) {
    case VerticalAlignment.VERTICAL_ALIGNMENT_CENTER:
      return { vbeginPx: (boxHeightPx - contentHeightPx) / 2, vsepPx: 0 };
    case VerticalAlignment.VERTICAL_ALIGNMENT_BOTTOM:
      return { vbeginPx: boxHeightPx - contentHeightPx, vsepPx: 0 };
    case VerticalAlignment.VERTICAL_ALIGNMENT_FILL:
      return { vbeginPx: 0, vsepPx: lineCount > 1 ? (boxHeightPx - contentHeightPx) / (lineCount - 1) : 0 };
    case VerticalAlignment.VERTICAL_ALIGNMENT_TOP:
    default:
      return none;
  }
}

/** The box a paragraph aligns inside, plus the node's own two alignment properties. */
interface RichTextAlignment {
  boxWidthPx: number;
  boxHeightPx: number;
  /** The top margin of the `normal` box above the text rect. Absent is 0. */
  boxTopPx?: number;
  horizontalAlignment?: number;
  verticalAlignment?: number;
  /** How far the scroll value has moved the text up (`vofs`, `rich_text_label.cpp:1613`). Absent is 0. */
  scrollOffsetPx?: number;
  /** Absent shows every glyph. */
  reveal?: RichTextReveal;
  /**
   * The whole text's height and line count, when `layout` holds only its shown prefix (Before
   * Shaping). Godot aligns by the full text (`:1619-1652`). Absent means `layout` is the whole text.
   */
  fullText?: { heightPx: number; lineCount: number };
}

/**
 * The layout with every FILL paragraph fitted to the text rect (`text_paragraph.cpp:234-292`).
 * `_shape_line` takes an `int p_width` (`rich_text_label.h:672`), so the fit width truncates.
 */
function fitFilledParagraphs(
  layout: RichTextLayout,
  isFilled: (firstLineIndex: number) => boolean,
  flagsOf: (firstLineIndex: number) => number,
  boxWidthPx: number
): RichTextLayout {
  const lines = justifyParagraphs(layout.lines, {
    widthPx: Math.trunc(boxWidthPx),
    flags: flagsOf,
    isFilled,
  });
  return { ...layout, lines };
}

/** Without a box, no line falls below it. */
const NO_BOX: RichTextAlignment = { boxWidthPx: 0, boxHeightPx: Infinity };

/** No paragraph above this one draws, however low its last line reaches (`rich_text_label.cpp:2006-2019`). */
function firstDrawnParagraph(paragraphEndsPx: readonly number[], scrollOffsetPx: number): number {
  const paragraphsAbove = countAtOrBelow(paragraphEndsPx, Math.trunc(scrollOffsetPx) - 1);
  return Math.min(paragraphsAbove, paragraphEndsPx.length - 1);
}

/** Each line's fractional top from the control's top, or undefined for a line that is not drawn. */
function drawnLineTopsPx(
  lines: readonly RichTextLineMetrics[],
  layout: RichTextLayout,
  { boxHeightPx, boxTopPx = 0, verticalAlignment, scrollOffsetPx = 0, fullText }: RichTextAlignment
): (number | undefined)[] {
  const { paragraphEndsPx } = richTextLineTopsPx(lines, layout);
  const firstParagraph = firstDrawnParagraph(paragraphEndsPx, scrollOffsetPx);
  const firstLine = layout.lines.findIndex((line) => line.paragraphIndex >= firstParagraph);
  const { vbeginPx, vsepPx } = richTextVerticalOffsets(
    fullText?.heightPx ?? contentHeightPx(paragraphEndsPx.at(-1)!, layout),
    boxHeightPx,
    verticalAlignment,
    (fullText?.lineCount ?? layout.lines.length) - firstLine
  );

  let isTextOver = false;
  let isParagraphOver = false;
  return lines.map(({ topPx, ascentPx, descentPx }, lineIndex) => {
    if (lineIndex < firstLine) return undefined;
    const drawnTopPx = topPx + vbeginPx + (lineIndex - firstLine) * vsepPx - scrollOffsetPx;
    // A line below the box ends its paragraph, a first line the text (`rich_text_label.cpp:973-975,2648`).
    const isBelowBox = drawnTopPx >= boxHeightPx;
    if (startsParagraph(layout.lines, lineIndex)) {
      isTextOver ||= isBelowBox;
      isParagraphOver = isTextOver;
    }
    isParagraphOver ||= isBelowBox;
    const topInControlPx = boxTopPx + drawnTopPx;
    // Not above the text rect: a line can scroll into the top margin (`rich_text_label.cpp:978`).
    const isAboveControl = topInControlPx + ascentPx + descentPx <= 0;
    return isParagraphOver || isAboveControl ? undefined : topInControlPx;
  });
}

/**
 * One placement per line and style run, with each line's top and baseline from
 * `richTextLineMetrics` and its alignment offsets. Alignment and direction resolve per
 * paragraph, since tags differ between paragraphs. Without `alignment`, the box is zero-width
 * and no line falls below it.
 */
export function layoutRichTextRuns(
  styledRuns: readonly StyledTextRun[],
  unfittedLayout: RichTextLayout,
  alignment?: RichTextAlignment
): RichTextRunPlacement[] {
  const boxWidthPx = alignment?.boxWidthPx ?? 0;
  // Every line of a paragraph aligns as its first item does (`rich_text_label.cpp:598-599`).
  const runAt = runAtFromRuns(styledRuns);
  const paragraphRunOf = (lineIndex: number): StyledTextRun | undefined =>
    runAt(unfittedLayout.lines[lineIndex]?.paragraphStart ?? 0);
  const alignmentOfLine = (lineIndex: number): number =>
    paragraphRunOf(lineIndex)?.alignment ?? alignment?.horizontalAlignment ?? HORIZONTAL_ALIGNMENT_LEFT;

  const isFilled = (firstLineIndex: number): boolean =>
    alignmentOfLine(firstLineIndex) === HORIZONTAL_ALIGNMENT_FILL;
  // A label with no FILL paragraph keeps its layout object.
  const hasFilledParagraph = unfittedLayout.lines.some(
    (_, i) => startsParagraph(unfittedLayout.lines, i) && isFilled(i)
  );
  const flagsOf = (firstLineIndex: number): number => paragraphRunOf(firstLineIndex)?.justificationFlags ?? 0;
  const layout = hasFilledParagraph
    ? fitFilledParagraphs(unfittedLayout, isFilled, flagsOf, boxWidthPx)
    : unfittedLayout;
  const perLine = runsByLine(styledRuns)(layout);
  const lineMetrics = lineMetricsOf(perLine, styledRuns, layout);

  const lineTopsPx = drawnLineTopsPx(lineMetrics, layout, alignment ?? NO_BOX);
  // Line metrics above count every glyph, shown or not: a hidden glyph still takes its line's height.
  const reveal = alignment?.reveal;
  const counted = reveal && countedLayoutForReveal(layout, styledRuns, reveal);
  const revealing =
    reveal && counted ? { reveal, counted, glyphs: revealedGlyphs(counted, reveal) } : undefined;

  const placements: RichTextRunPlacement[] = [];
  perLine.forEach((segments, lineIndex) => {
    // Fractional: Godot floors each glyph, not the line top (`text_server_adv.cpp:4083`).
    const lineTopPx = lineTopsPx[lineIndex];
    if (lineTopPx === undefined) return;
    const { ascentPx, descentPx, textAscentPx, textDescentPx } = lineMetrics[lineIndex]!;
    const lineWidthPx = shapedTextSizeWidthPx(layout.lines[lineIndex]?.widthPx ?? 0);
    const isRtl = isDrawnRtl(paragraphRunOf(lineIndex)?.bidi ?? {});
    // The text rect starts after the inset, or ends before it under RTL (`:988-996`).
    const indentPx = layout.lines[lineIndex]?.indentPx ?? 0;
    const lineOffsetXPx =
      (isRtl ? 0 : indentPx) +
      richTextHorizontalOffsetPx(lineWidthPx, boxWidthPx - indentPx, alignmentOfLine(lineIndex), isRtl);
    const line = layout.lines[lineIndex]!;
    const linePen = linePenOf(line, lineOffsetXPx);
    const marker = startsParagraph(layout.lines, lineIndex)
      ? layout.listings?.get(line.paragraphStart!)?.marker
      : undefined;
    const isMarkerShown =
      !marker || !revealing || isPrefixShown(revealing.counted, revealing.reveal, line, revealing.glyphs);
    if (marker && isMarkerShown) {
      // Beside the text, on the side it starts from (`:1021-1038`).
      const markerXPx = isRtl ? lineOffsetXPx + lineWidthPx : lineOffsetXPx - marker.widthPx;
      placements.push({
        lineIndex,
        lineTopPx,
        lineOffsetXPx: markerXPx,
        underline: null,
        color: marker.color,
        outline: marker.outline,
        fontSizePx: marker.fontSizePx,
        layout: marker.layout,
        layoutXPx: markerXPx,
      });
    }
    for (const shownSegment of segments) {
      const segment = revealing ? withGlyphs(shownSegment, revealing.glyphs) : shownSegment;
      if (!segment) continue;
      const run = styledRuns[segment.runIndex]!;
      placements.push({
        lineIndex,
        lineTopPx,
        lineOffsetXPx,
        underline: run.underline ? (line.underline ?? NO_UNDERLINE_PX) : null,
        color: run.color,
        outline: run.outline,
        fontSizePx: run.fontSizePx,
        layout: soloRunLayout(segment, layout, { ascentPx, descentPx }, linePen),
        layoutXPx: 0,
        image: run.image
          ? {
              spec: run.image.spec,
              xPx: segment.glyphs[0]?.x ?? 0,
              yPx:
                ascentPx +
                imageBaselineOffsetPx(
                  textAscentPx,
                  textDescentPx,
                  run.image.sizePx.y,
                  run.image.spec.alignment
                ),
              widthPx: run.image.sizePx.x,
              heightPx: run.image.sizePx.y,
            }
          : undefined,
      });
    }
  });

  return placements;
}

/** In `TextRun`'s pen space (Y-down from the line top), on whole pixels of the control. */
interface UnderlineRectPx {
  /** Left edge: the first column the first glyph's pen `x` covers, as `rich_text_label.cpp:1216-1244`'s `ul_start` sits at the pen, not the ink. */
  x0: number;
  /** Right edge, exclusive: one past the last column the last glyph's pen `x` + advance covers. */
  x1: number;
  /** Top edge: the first pixel row Godot's quad covers. */
  topPx: number;
  /** Whole rows the quad covers: 1 for a stroke at its 1 px floor. */
  heightPx: number;
}

/**
 * A `[u]` run's stroke rect, snapped to the pixels Godot's quad covers, or `null`
 * with no glyphs. The stroke centres `upos` below the baseline (`rich_text_label.cpp:1055`,
 * `:1242-1244`), `MAX(1.0, uth * base_scale)` thick (`:1243`). `baseScale` is the theme's default
 * base scale, the theme scale for the default theme (`make_default_theme`).
 */
export function underlineRectPx(
  glyphs: readonly GlyphPlacement[],
  lineAscentPx: number,
  metrics: UnderlinePx,
  baseScale: number,
  /** The place of the line's pen 0 and top in the control, whose own origin is on a whole pixel. */
  linePx: Readonly<Vector2>
): UnderlineRectPx | null {
  if (glyphs.length === 0) return null;

  const first = glyphs[0]!;
  const last = glyphs[glyphs.length - 1]!;
  const centerY = linePx.y + lineAscentPx + metrics.positionPx;
  const widthPx = Math.max(1, metrics.thicknessPx * baseScale);

  // Godot's un-antialiased quad covers whole rows, where this multisampled canvas would feather two.
  const rows = coveredPixelRange(centerY - widthPx / 2, centerY + widthPx / 2);
  const columns = coveredPixelRange(linePx.x + first.x, linePx.x + last.x + last.advance);

  return {
    x0: columns.first - linePx.x,
    x1: columns.last + 1 - linePx.x,
    topPx: rows.first - linePx.y,
    heightPx: rows.last + 1 - rows.first,
  };
}
