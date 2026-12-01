import { describe, expect, it } from 'vitest';
import { drawnWithoutOf } from './drawnWithout';

describe('drawnWithoutOf', () => {
  it('reads the part a page draws without', () => {
    expect(drawnWithoutOf('?fixture=dungeon&without=shadows')).toBe('shadows');
  });

  it('draws every part for a page that names none or an unknown one', () => {
    expect([drawnWithoutOf(''), drawnWithoutOf('?without=lights')]).toEqual([null, null]);
  });
});
