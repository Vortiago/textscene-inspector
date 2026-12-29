import { describe, expect, it } from 'vitest';
import { localMinima } from './localMinima';
import { path } from './path.testkit';

const minimaOf = (...polygons: string[]) => localMinima(polygons.map(path)).map(({ point }) => point);

describe('localMinima', () => {
  it('finds each corner where a polygon turns up, the lowest on the screen first', () => {
    expect(minimaOf('0,0 4,8 8,2 12,9 16,0')).toEqual(path('12,9 4,8'));
  });

  it('orders the minima of one scanline by x', () => {
    expect(minimaOf('20,0 24,0 22,8', '0,0 4,0 2,8')).toEqual(path('2,8 22,8'));
  });

  it('takes the last corner of a horizontal run', () => {
    expect(minimaOf('0,0 8,0 8,8 0,8')).toEqual(path('0,8'));
  });

  it.each([
    ['a flat polygon', '0,0 8,0 4,0'],
    ['a polygon of two corners', '0,0 8,8'],
    ['a polygon of one corner three times', '1,1 1,1 1,1'],
  ])('finds none in %s', (_name, polygon) => {
    expect(minimaOf(polygon)).toEqual([]);
  });

  it.each([
    ['a repeated corner', '4,0 8,8 8,8 0,8 0,8'],
    ['a closing corner', '4,0 8,8 0,8 4,0'],
  ])('leaves out %s', (_name, polygon) => {
    const [minimum] = localMinima([path(polygon)]);
    const { next, previous } = minimum!;
    expect([previous.point, minimum!.point, next.point]).toEqual(path('8,8 0,8 4,0'));
    expect(next.next).toBe(previous);
  });

  it('marks the corner where the polygon turns down', () => {
    const [minimum] = localMinima([path('4,0 8,8 0,8')]);
    expect(minimum!.next.point).toEqual({ x: 4, y: 0 });
    expect(minimum!.next.isLocalMaximum).toBe(true);
  });
});
