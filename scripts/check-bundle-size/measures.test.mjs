import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordMeasure, withMeasure } from './measures.mjs';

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

  it('throws on a record that is not JSON', () => {
    expect(() => withMeasure('{', 'webview', 900, 1000)).toThrow(SyntaxError);
  });
});

describe('recordMeasure', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'measures-'));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true });
  });

  it('writes the record in a folder it creates', () => {
    const path = join(dir, 'new', 'sizes.json');
    vi.stubEnv('BUNDLE_SIZES_FILE', path);

    recordMeasure({ name: 'webview', gz: 900, budget: 1000 });

    expect(JSON.parse(readFileSync(path, 'utf8')).sizes).toEqual({ webview: 900 });
  });

  it('adds a second measure to the record', () => {
    const path = join(dir, 'sizes.json');
    vi.stubEnv('BUNDLE_SIZES_FILE', path);

    recordMeasure({ name: 'webview', gz: 900, budget: 1000 });
    recordMeasure({ name: 'webPublicFirstPaint', gz: 500, budget: 600 });

    expect(JSON.parse(readFileSync(path, 'utf8')).sizes).toEqual({ webview: 900, webPublicFirstPaint: 500 });
  });

  it('throws on a record that is not JSON', () => {
    const path = join(dir, 'sizes.json');
    writeFileSync(path, '{');
    vi.stubEnv('BUNDLE_SIZES_FILE', path);

    expect(() => recordMeasure({ name: 'webview', gz: 900, budget: 1000 })).toThrow(SyntaxError);
  });

  it('writes nothing when no record file is set, as in a local run', () => {
    vi.stubEnv('BUNDLE_SIZES_FILE', '');

    recordMeasure({ name: 'webview', gz: 900, budget: 1000 });

    expect(readdirSync(dir)).toEqual([]);
  });
});
