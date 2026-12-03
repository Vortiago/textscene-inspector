import { describe, expect, it } from 'vitest';
import { bundleSizeComment } from './bundleSizeComment.mjs';

const BASE = {
  sha: '0123456789abcdef',
  sizes: { webview: 1_800_000, webPublicFirstPaint: 1_300_000 },
  budgets: { webview: 1_900_000, webPublicFirstPaint: 1_350_000 },
};
const HEAD = {
  sha: 'fedcba9876543210',
  sizes: { webview: 1_802_048, webPublicFirstPaint: 1_299_000 },
  budgets: BASE.budgets,
};

describe('bundleSizeComment', () => {
  it('starts with the marker the workflow finds the comment by', () => {
    expect(bundleSizeComment(HEAD, BASE, 'main').split('\n')[0]).toBe('<!-- bundle-size -->');
  });

  it('gives the bytes a bundle adds against the base, and its headroom', () => {
    expect(bundleSizeComment(HEAD, BASE, 'main')).toContain(
      '| VS Code webview script | 1,800,000 | 1,802,048 | +2,048 | 1,900,000 | 97,952 |'
    );
  });

  it('gives the bytes a bundle saves as a negative change', () => {
    expect(bundleSizeComment(HEAD, BASE, 'main')).toContain(
      '| Web previewer first paint, public edition | 1,300,000 | 1,299,000 | -1,000 | 1,350,000 | 51,000 |'
    );
  });

  it('names the head commit it measured and the base commit it compares with', () => {
    expect(bundleSizeComment(HEAD, BASE, 'main')).toContain('of fedcba987654 against `main` at 0123456789ab');
  });

  it('flags a raised budget as one only the owner approves', () => {
    const raised = { ...HEAD, budgets: { ...HEAD.budgets, webview: 2_000_000 } };

    const comment = bundleSizeComment(raised, BASE, 'main');

    expect(comment).toContain('| 2,000,000 (was 1,900,000) |');
    expect(comment).toContain('changes a size budget');
  });

  it('asks a pull request that adds bytes for what it tried to remove them', () => {
    expect(bundleSizeComment(HEAD, BASE, 'main')).toContain('says in its description what it tried');
  });

  it('asks nothing of a pull request that adds no bytes', () => {
    const smaller = { ...HEAD, sizes: { webview: 1_799_000, webPublicFirstPaint: 1_299_000 } };

    expect(bundleSizeComment(smaller, BASE, 'main')).not.toContain('says in its description');
  });

  it('raises nothing for a bundle the base has no budget for', () => {
    const base = { ...BASE, budgets: { webview: BASE.budgets.webview } };

    expect(bundleSizeComment(HEAD, base, 'main')).not.toContain('changes a size budget');
  });

  it('leaves out a bundle whose budget is not a number', () => {
    const forged = { ...HEAD, budgets: { ...HEAD.budgets, webview: '[link](https://example.com)' } };

    expect(bundleSizeComment(forged, BASE, 'main')).not.toContain('VS Code webview script');
  });

  it('leaves out every bundle of a measure with no budgets', () => {
    expect(bundleSizeComment({ sha: HEAD.sha, sizes: HEAD.sizes }, BASE, 'main')).not.toContain('| VS Code');
  });

  it('leaves out every bundle of a measure with no sizes', () => {
    expect(bundleSizeComment({ sha: HEAD.sha, budgets: HEAD.budgets }, BASE, 'main')).not.toContain(
      '| VS Code'
    );
  });

  it('says nothing about budgets when none changed', () => {
    expect(bundleSizeComment(HEAD, BASE, 'main')).not.toContain('changes a size budget');
  });

  it('flags a bundle over its budget', () => {
    const over = { ...HEAD, sizes: { ...HEAD.sizes, webview: 1_900_001 } };

    expect(bundleSizeComment(over, BASE, 'main')).toContain('| 1 over |');
  });

  it('leaves the change open when the base has no measure', () => {
    const comment = bundleSizeComment(HEAD, null, 'main');

    expect(comment).toContain('| VS Code webview script | none | 1,802,048 | unknown | 1,900,000 | 97,952 |');
    expect(comment).toContain('No measure of `main` at or before the base commit was found');
  });
});
