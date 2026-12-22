import { getFontAscentPx, getFontDescentPx, type FontMetrics, type FontSpacing } from './fontMetrics';
import { perObject } from '@textscene/utils/perObject';

export const NO_SPACING: FontSpacing = Object.freeze({ top: 0, bottom: 0, space: 0, glyph: 0 });

/** What `FontVariation` hands the text server for its face (`font.cpp:2422-2437`). */
export interface FaceSpacing {
  readonly spacing: FontSpacing;
  readonly baselineOffset: number;
}

export const NO_FACE_SPACING: FaceSpacing = Object.freeze({ spacing: NO_SPACING, baselineOffset: 0 });

function isUnspaced({ top, bottom, space, glyph }: FontSpacing): boolean {
  return top === 0 && bottom === 0 && space === 0 && glyph === 0;
}

function spacingKey({ top, bottom, space, glyph }: FontSpacing): string {
  return `${top},${bottom},${space},${glyph}`;
}

function faceSpacingKey({ spacing, baselineOffset }: FaceSpacing): string {
  return `${spacingKey(spacing)},${baselineOffset}`;
}

export function faceSpacingOf(face: FontMetrics): FaceSpacing {
  return { spacing: face.spacing ?? NO_SPACING, baselineOffset: face.baselineOffset ?? 0 };
}

/** One wrapper per face and spacing, so a layout memoised on the face keeps its hits. */
const spacedFacesOf = perObject((_face: FontMetrics) => new Map<string, FontMetrics>());

/**
 * A variation over a variation takes its own spacing (`font.cpp:3128-3131`).
 * @canonical put a font's extra spacing and baseline offset on a face
 */
export function withSpacing<Metrics extends FontMetrics>(
  metrics: Metrics,
  faceSpacing: FaceSpacing
): Metrics {
  const key = faceSpacingKey(faceSpacing);
  if (faceSpacingKey(faceSpacingOf(metrics)) === key) return metrics;
  const byKey = spacedFacesOf(metrics);
  let spaced = byKey.get(key);
  if (!spaced) {
    spaced = Object.create(metrics, {
      spacing: { value: isUnspaced(faceSpacing.spacing) ? undefined : faceSpacing.spacing },
      baselineOffset: { value: faceSpacing.baselineOffset || undefined },
    }) as FontMetrics;
    byKey.set(key, spaced);
  }
  return spaced as Metrics;
}

/** The ascent a glyph of `face` gives its line (`text_server_adv.cpp:5161`). */
export function getFontSpacedAscentPx(face: FontMetrics, fontSizePx: number): number {
  return getFontAscentPx(face, fontSizePx) + (face.spacing?.top ?? 0);
}

/** The descent a glyph of `face` gives its line (`text_server_adv.cpp:5162`). */
export function getFontSpacedDescentPx(face: FontMetrics, fontSizePx: number): number {
  return getFontDescentPx(face, fontSizePx) + (face.spacing?.bottom ?? 0);
}

/** A `float` that nothing rounds (`text_server_adv.cpp:7092-7101`). */
export function getFontBaselineShiftPx(face: FontMetrics, fontSizePx: number): number {
  const baselineOffset = face.baselineOffset ?? 0;
  if (baselineOffset === 0) return 0;
  return Math.fround(
    baselineOffset * (getFontAscentPx(face, fontSizePx) + getFontDescentPx(face, fontSizePx))
  );
}

/** One wrapper per face and reported spacing, so a layout memoised on the face keeps its hits. */
const reportingFacesOf = perObject((_face: FontMetrics) => new Map<string, FontMetrics>());

/** @canonical put what a font's get_spacing answers on a face */
export function withReportedSpacing<Metrics extends FontMetrics>(
  metrics: Metrics,
  reportedSpacing: FontSpacing
): Metrics {
  const key = spacingKey(reportedSpacing);
  if (spacingKey(metrics.reportedSpacing ?? NO_SPACING) === key) return metrics;
  const byKey = reportingFacesOf(metrics);
  let reporting = byKey.get(key);
  if (!reporting) {
    reporting = Object.create(metrics, {
      reportedSpacing: { value: isUnspaced(reportedSpacing) ? undefined : reportedSpacing },
    }) as FontMetrics;
    byKey.set(key, reporting);
  }
  return reporting as Metrics;
}
