import { describe, expect, it } from 'vitest';
import { withMeasure } from './measures.mjs';

describe('withMeasure', () => {
  it('starts a record with the bundle size and its budget', () => {
    expect(JSON.parse(withMeasure('', 'webview', 900, 1000))).toEqual({
      sizes: { webview: 900 },
      budgets: { webview: 1000 },
    });
  });

  it('keeps the measures of the other bundles', () => {
    const first = withMeasure('', 'webview', 900, 1000);

    expect(JSON.parse(withMeasure(first, 'webPublicFirstPaint', 500, 600))).toEqual({
      sizes: { webview: 900, webPublicFirstPaint: 500 },
      budgets: { webview: 1000, webPublicFirstPaint: 600 },
    });
  });
});
