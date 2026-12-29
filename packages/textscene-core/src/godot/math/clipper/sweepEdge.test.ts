import { describe, expect, it } from 'vitest';
import { localMinima } from './localMinima';
import { Outline } from './outline';
import { boundsFrom, SweepEdge } from './sweepEdge';
import { path } from './path.testkit';

const boundsOf = (polygon: string) => boundsFrom(localMinima([path(polygon)])[0]!);

describe('boundsFrom', () => {
  it('puts the edge that leans left first', () => {
    const [left, right] = boundsOf('4,8 0,0 8,0');
    expect([left.top.x, right.top.x]).toEqual([0, 8]);
  });

  it('does not depend on the winding', () => {
    const [left, right] = boundsOf('4,8 8,0 0,0');
    expect([left.top.x, right.top.x]).toEqual([0, 8]);
    expect([left.windDirection, right.windDirection]).toEqual([-1, 1]);
  });

  it.each([
    ['right', '0,8 0,0 8,0 8,8', [false, true]],
    ['left', '8,8 8,0 0,0 0,8', [true, false]],
  ])('puts a horizontal edge that goes %s on that side (edge case)', (_side, polygon, isHorizontal) => {
    expect(boundsOf(polygon).map((edge) => edge.isHorizontal())).toEqual(isHorizontal);
  });
});

describe('SweepEdge', () => {
  const edgeUp = (polygon: string, windDirection: 1 | -1 = 1) =>
    new SweepEdge(localMinima([path(polygon)])[0]!, windDirection, true);

  it('rounds its x at a scanline to the even step', () => {
    const edge = edgeUp('0,8 5,-2 9,-2');
    expect([8, 7, 5, -2].map((y) => edge.xAt(y))).toEqual([0, 0, 2, 5]);
  });

  it('advances along the polygon to the next corner', () => {
    const edge = edgeUp('0,8 1,4 9,0');
    edge.advance();
    expect([edge.bottom, edge.top]).toEqual(path('1,4 9,0'));
    expect(edge.isAtMaximum()).toBe(true);
  });

  it('advances against the order of the corners when it winds down', () => {
    const edge = edgeUp('0,8 9,0 1,4', -1);
    expect(edge.pointAfterTop()).toEqual({ x: 9, y: 0 });
    edge.advance();
    expect([edge.bottom, edge.top]).toEqual(path('1,4 9,0'));
  });

  it('takes in a horizontal edge that goes back', () => {
    const edge = edgeUp('0,8 0,4 8,4 4,4 4,0');
    edge.advance();
    expect([edge.bottom, edge.top]).toEqual(path('0,4 4,4'));
    expect(edge.pointAfterTop()).toEqual({ x: 4, y: 0 });
  });

  it('finds the maximum at the end of a horizontal run, and none where the run goes up', () => {
    expect(edgeUp('0,8 0,0 4,0 8,0').maximumOfRun()?.point).toEqual({ x: 8, y: 0 });
    expect(edgeUp('0,8 0,4 8,4 8,0').maximumOfRun()).toBeNull();
  });

  it('is right of an edge that starts at the same corner and leans left', () => {
    const [left, right] = boundsOf('4,8 0,0 8,0');
    expect(right.isRightOf(left)).toBe(true);
    expect(left.isRightOf(right)).toBe(false);
  });

  it('draws the front of the outline that names it', () => {
    const edge = edgeUp('0,8 5,-2 9,-2');
    expect(edge.drawsFront()).toBe(false);
    edge.outline = new Outline(0, null);
    edge.outline.backEdge = edge;
    expect(edge.drawsFront()).toBe(false);
    edge.outline.frontEdge = edge;
    expect(edge.drawsFront()).toBe(true);
  });
});
