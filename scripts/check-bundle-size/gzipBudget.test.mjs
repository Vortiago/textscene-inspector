import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportGzipBudget } from './gzipBudget.mjs';

const BUDGET = 1000;

describe('reportGzipBudget', () => {
  beforeEach(() => {
    for (const level of ['log', 'warn', 'error']) vi.spyOn(console, level).mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('passes a size at the budget', () => {
    expect(reportGzipBudget('script', { gz: 1000 }, BUDGET, true)).toBe(false);
  });

  it('reports a size over the budget as an error when enforced', () => {
    expect(reportGzipBudget('script', { gz: 1001 }, BUDGET, true)).toBe(true);
    expect(console.error).toHaveBeenCalledOnce();
  });

  it('reports a size over the budget as a warning when not enforced', () => {
    expect(reportGzipBudget('script', { gz: 1001 }, BUDGET, false)).toBe(true);
    expect(console.warn).toHaveBeenCalledOnce();
  });
});
