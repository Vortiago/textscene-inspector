import { describe, expect, it } from 'vitest';
import { sizeReport } from './pushSize.mjs';

const head = { sizes: { webview: 2_576_156 }, budgets: { webview: 2_631_000 } };

describe('sizeReport', () => {
  it('names the bytes the push adds against the base', () => {
    const base = { sha: '0123456789abcdef', sizes: { webview: 2_575_000 } };
    expect(sizeReport(head, base)).toEqual([
      'webview: 2,576,156 B gzipped, +1,156 B against 0123456789ab, 54,844 B under the budget of 2,631,000 B.',
      'A push that adds bytes says in its pull request what it tried to remove them.',
    ]);
  });

  it('names the bytes the push removes, with no note', () => {
    const base = { sha: '0123456789abcdef', sizes: { webview: 2_580_000 } };
    expect(sizeReport(head, base)).toEqual([
      'webview: 2,576,156 B gzipped, -3,844 B against 0123456789ab, 54,844 B under the budget of 2,631,000 B.',
    ]);
  });

  it('names the bytes over the budget', () => {
    const over = { sizes: { webview: 2_636_000 }, budgets: { webview: 2_631_000 } };
    expect(sizeReport(over, null)).toEqual([
      'webview: 2,636,000 B gzipped, no measure of the base found, 5,000 B over the budget of 2,631,000 B.',
    ]);
  });

  it('says when no base measure was found', () => {
    expect(sizeReport(head, null)).toEqual([
      'webview: 2,576,156 B gzipped, no measure of the base found, 54,844 B under the budget of 2,631,000 B.',
    ]);
  });
});
