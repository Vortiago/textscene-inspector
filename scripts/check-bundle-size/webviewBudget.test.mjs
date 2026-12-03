import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDGETS } from './budgets.mjs';
import { checkWebviewBudget, findExtraScripts } from './webviewBudget.mjs';

const webview = vi.hoisted(() => ({ dir: '' }));
vi.mock('./paths.mjs', async (importOriginal) => ({
  ...(await importOriginal()),
  get WEBVIEW_DIR() {
    return webview.dir;
  },
}));

describe('findExtraScripts', () => {
  it('passes a build of the entry, its stylesheet and their source maps', () => {
    expect(findExtraScripts(['webview.js', 'webview.css', 'webview.js.map', 'webview.css.map'])).toEqual([]);
  });

  it('names each chunk a split build writes', () => {
    expect(findExtraScripts(['webview.js', 'chunks', 'chunks/chunk-A.js', 'chunks/panel-B.js'])).toEqual([
      'chunks/chunk-A.js',
      'chunks/panel-B.js',
    ]);
  });

  it('names a script written beside the entry', () => {
    expect(findExtraScripts(['webview.js', 'worker.js'])).toEqual(['worker.js']);
  });
});

describe('checkWebviewBudget', () => {
  let root;
  let record;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'webview-budget-'));
    webview.dir = join(root, 'webview');
    mkdirSync(webview.dir);
    record = join(root, 'sizes.json');
    vi.stubEnv('BUNDLE_SIZES_FILE', record);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true });
  });

  it('passes a script under its budget', () => {
    writeFileSync(join(webview.dir, 'webview.js'), 'console.log(1);');

    expect(checkWebviewBudget(true)).toBe('ok');
  });

  it('records the measure under the budgeted name', () => {
    writeFileSync(join(webview.dir, 'webview.js'), 'console.log(1);');

    checkWebviewBudget(true);

    expect(Object.keys(JSON.parse(readFileSync(record, 'utf8')).sizes)).toEqual(['webview']);
  });

  it('fails a script over its budget', () => {
    // Random bytes do not compress, so the gzipped script stays over the budget.
    writeFileSync(join(webview.dir, 'webview.js'), randomBytes(BUDGETS.webview + 1024));

    expect(checkWebviewBudget(true)).toBe('over-budget');
  });

  it('reports a build that wrote no entry', () => {
    expect(checkWebviewBudget(true)).toBe('missing-entry');
  });
});
