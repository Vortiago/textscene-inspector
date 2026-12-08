import { describe, expect, it } from 'vitest';
import { truncate } from './truncate.js';

describe('truncate', () => {
  it('drops the elements past the length', () => {
    const list = [1, 2, 3, 4];
    truncate(list, 2);
    expect(list).toEqual([1, 2]);
  });

  it('leaves a list no longer than the length as it is', () => {
    const list = [1, 2];
    truncate(list, 5);
    expect(list).toEqual([1, 2]);
  });
});
