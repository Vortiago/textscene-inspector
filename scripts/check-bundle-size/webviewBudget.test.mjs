import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'webview-budget-'));
    webview.dir = join(root, 'webview');
    mkdirSync(webview.dir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true });
  });

  it('passes a script under its budget', () => {
    writeFileSync(join(webview.dir, 'webview.js'), 'console.log(1);');

    expect(checkWebviewBudget(true).verdict).toBe('ok');
  });

  it('measures the script under its budget name', () => {
    writeFileSync(join(webview.dir, 'webview.js'), 'console.log(1);');

    expect(Object.keys(BUDGETS)).toContain(checkWebviewBudget(true).measure.name);
  });

  it('fails a script over its budget', () => {
    // Random bytes do not compress, so the gzipped script stays over the budget.
    writeFileSync(join(webview.dir, 'webview.js'), randomBytes(BUDGETS.webview + 1024));

    expect(checkWebviewBudget(true).verdict).toBe('over-budget');
  });

  it('reports a build that wrote no entry', () => {
    expect(checkWebviewBudget(true).verdict).toBe('missing-entry');
  });
});
