import { describe, expect, it } from 'vitest';
import { BUDGETS } from '../check-bundle-size/budgets.mjs';
import { bundleSizeComment, TITLES } from './bundleSizeComment.mjs';

const BASE = {
  sha: '0123456789abcdef',
  sizes: { webview: 1_800_000, webPublicFirstPaint: 1_300_000 },
  budgets: { webview: 1_900_000, webPublicFirstPaint: 1_350_000 },
};
const MAIN = { ref: 'main', sha: BASE.sha };
const HEAD = {
  sha: 'fedcba9876543210',
  sizes: { webview: 1_802_048, webPublicFirstPaint: 1_299_000 },
  budgets: BASE.budgets,
};

describe('bundleSizeComment', () => {
  it('starts with the marker the workflow finds the comment by', () => {
    expect(bundleSizeComment(HEAD, BASE, MAIN).split('\n')[0]).toBe('<!-- bundle-size -->');
  });

  it('gives the bytes a bundle adds against the base, and its headroom', () => {
    expect(bundleSizeComment(HEAD, BASE, MAIN)).toContain(
      '| VS Code webview script | 1,800,000 | 1,802,048 | +2,048 | 1,900,000 | 97,952 |'
    );
  });

  it('gives the bytes a bundle saves as a negative change', () => {
    expect(bundleSizeComment(HEAD, BASE, MAIN)).toContain(
      '| Web previewer first paint, public edition | 1,300,000 | 1,299,000 | -1,000 | 1,350,000 | 51,000 |'
    );
  });

  it('names the head commit and the base commit it merged into and compares with', () => {
    expect(bundleSizeComment(HEAD, BASE, MAIN)).toContain(
      'of fedcba987654 merged into `main` at 0123456789ab, against that commit.'
    );
  });

  it('says when it compares with a base commit older than the one the head merged into', () => {
    const newer = { ref: 'main', sha: 'aaaaaaaaaaaaaaaa' };

    expect(bundleSizeComment(HEAD, BASE, newer)).toContain(
      'against the older 0123456789ab, the newest measured commit before it.'
    );
  });

  it('leaves a higher budget against an older base to the diff of budgets.mjs', () => {
    const raised = { ...HEAD, budgets: { ...HEAD.budgets, webview: 2_000_000 } };

    const comment = bundleSizeComment(raised, BASE, { ref: 'main', sha: 'aaaaaaaaaaaaaaaa' });

    expect(comment).not.toContain('This pull request raises a size budget');
    expect(comment).toContain('The diff of `budgets.mjs` shows whether this pull request raises it');
  });

  it('gives a raised budget beside the base budget', () => {
    const raised = { ...HEAD, budgets: { ...HEAD.budgets, webview: 2_000_000 } };

    expect(bundleSizeComment(raised, BASE, MAIN)).toContain('| 2,000,000 (was 1,900,000) |');
  });

  it('flags a raised budget as one only the owner approves', () => {
    const raised = { ...HEAD, budgets: { ...HEAD.budgets, webview: 2_000_000 } };

    expect(bundleSizeComment(raised, BASE, MAIN)).toContain('This pull request raises a size budget');
  });

  it('asks a pull request that adds bytes for what it tried to remove them', () => {
    expect(bundleSizeComment(HEAD, BASE, MAIN)).toContain('says in its description what it tried');
  });

  it('asks nothing of a pull request that adds no bytes', () => {
    const smaller = { ...HEAD, sizes: { webview: 1_799_000, webPublicFirstPaint: 1_299_000 } };

    expect(bundleSizeComment(smaller, BASE, MAIN)).not.toContain('says in its description');
  });

  it('raises nothing for a bundle the base has no budget for', () => {
    const base = { ...BASE, budgets: { webview: BASE.budgets.webview } };

    expect(bundleSizeComment(HEAD, base, MAIN)).not.toContain('raises a size budget');
  });

  it('writes no budget that is not a number into the comment', () => {
    const forged = { ...HEAD, budgets: { ...HEAD.budgets, webview: '[link](https://example.com)' } };

    expect(bundleSizeComment(forged, BASE, MAIN)).not.toContain('example.com');
  });

  it('says which bundle the head did not measure', () => {
    const sizes = { webview: HEAD.sizes.webview };

    expect(bundleSizeComment({ ...HEAD, sizes }, BASE, MAIN)).toContain(
      `| Web previewer first paint, public edition | 1,300,000 | ${Array(4).fill('not measured').join(' | ')} |`
    );
  });

  it('says every bundle of a build that stopped before it measured is not measured', () => {
    const comment = bundleSizeComment({ sha: HEAD.sha, sizes: {}, budgets: {} }, BASE, MAIN);

    expect(comment).toContain('| VS Code webview script | 1,800,000 | not measured |');
    expect(comment).toContain('| Web previewer first paint, public edition | 1,300,000 | not measured |');
  });

  it('says every bundle of a measure with no budgets is not measured', () => {
    const comment = bundleSizeComment({ sha: HEAD.sha, sizes: HEAD.sizes }, BASE, MAIN);

    expect(comment).toContain('| VS Code webview script | 1,800,000 | not measured |');
  });

  it('raises nothing for a lower budget', () => {
    const lowered = { ...HEAD, budgets: { ...HEAD.budgets, webview: 1_850_000 } };

    expect(bundleSizeComment(lowered, BASE, MAIN)).not.toContain('raises a size budget');
  });

  it('has a title for each budgeted bundle', () => {
    expect(Object.keys(TITLES).sort()).toEqual(Object.keys(BUDGETS).sort());
  });

  it('says nothing about budgets when none changed', () => {
    expect(bundleSizeComment(HEAD, BASE, MAIN)).not.toContain('raises a size budget');
  });

  it('flags a bundle over its budget', () => {
    const over = { ...HEAD, sizes: { ...HEAD.sizes, webview: 1_900_001 } };

    expect(bundleSizeComment(over, BASE, MAIN)).toContain('| 1 over |');
  });

  it('leaves the change open when the base has no measure', () => {
    expect(bundleSizeComment(HEAD, null, MAIN)).toContain(
      '| VS Code webview script | none | 1,802,048 | unknown | 1,900,000 | 97,952 |'
    );
  });

  it('says when the base has no measure', () => {
    expect(bundleSizeComment(HEAD, null, MAIN)).toContain(
      'No measure of `main` at or before that commit was found.'
    );
  });
});
