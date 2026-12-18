import { describe, expect, it } from 'vitest';
import { abortError, isAbortError } from './localJob';

describe('isAbortError', () => {
  it('knows the rejection of a cancelled job', () => {
    expect(isAbortError(abortError())).toBe(true);
  });

  it('takes a failure for no cancellation', () => {
    expect(isAbortError(new Error('the job threw'))).toBe(false);
  });

  it('takes a DOMException of another name for no cancellation', () => {
    expect(isAbortError(new DOMException('gone', 'NotFoundError'))).toBe(false);
  });
});
