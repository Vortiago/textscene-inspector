import { describe, expect, it } from 'vitest';
import { NO_SPACING, withReportedSpacing } from './fontSpacing';
import { OPEN_SANS_FONT_METRICS } from './openSansFontMetrics';

const SPACING = { top: 1, bottom: 2, space: 3, glyph: 4 };

describe('withReportedSpacing', () => {
  it('puts the spacing on a face that keeps every other field', () => {
    const face = withReportedSpacing(OPEN_SANS_FONT_METRICS, SPACING);
    expect(face.reportedSpacing).toEqual(SPACING);
    expect([face.spacing, face.unitsPerEm]).toEqual([undefined, OPEN_SANS_FONT_METRICS.unitsPerEm]);
  });

  it('answers one face for equal spacing, so a layout memoised on it keeps its hits', () => {
    expect(withReportedSpacing(OPEN_SANS_FONT_METRICS, { ...SPACING })).toBe(
      withReportedSpacing(OPEN_SANS_FONT_METRICS, SPACING)
    );
  });

  it('is the face itself where it reports the spacing already', () => {
    expect(withReportedSpacing(OPEN_SANS_FONT_METRICS, NO_SPACING)).toBe(OPEN_SANS_FONT_METRICS);
  });

  it('takes the spacing off a face again', () => {
    const face = withReportedSpacing(OPEN_SANS_FONT_METRICS, SPACING);
    expect(withReportedSpacing(face, NO_SPACING).reportedSpacing).toBeUndefined();
  });
});
