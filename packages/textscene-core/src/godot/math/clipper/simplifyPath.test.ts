import { describe, expect, it } from 'vitest';
import { simplifyPath } from './simplifyPath';
import { path } from './path.testkit';

describe('simplifyPath', () => {
  it('drops a corner closer to the line than the limit', () => {
    expect(simplifyPath(path('0,0 5,0.009 10,0 10,10'), 0.01)).toEqual(path('0,0 10,0 10,10'));
  });

  it('keeps a corner further from the line than the limit', () => {
    const corners = path('0,0 5,0.011 10,0 10,10');
    expect(simplifyPath(corners, 0.01)).toEqual(corners);
  });

  it('drops every corner on a line', () => {
    expect(simplifyPath(path('0,0 2,0 4,0 8,0 8,8 4,8 0,8 0,4'), 0.01)).toEqual(path('0,0 8,0 8,8 0,8'));
  });

  it.each([
    ['before', '0,0 5,0.009 10,0.012 20,0 20,20', '0,0 10,0.012 20,0 20,20'],
    ['after', '20,20 20,0 10,0.012 5,0.009 0,0', '20,20 20,0 10,0.012 0,0'],
  ])('measures a corner again when the one %s it drops', (_side, polygon, simplified) => {
    expect(simplifyPath(path(polygon), 0.01)).toEqual(path(simplified));
  });

  it('keeps a triangle of no area (edge case)', () => {
    const line = path('0,0 5,0 10,0');
    expect(simplifyPath(line, 0.01)).toEqual(line);
  });
});
