import { describe, expect, it } from 'vitest';
import { crossingsBetween } from './crossings';
import { localMinima } from './localMinima';
import { SweepEdge } from './sweepEdge';
import { path } from './path.testkit';

/** Edges from y 8 to y 0, each written as `bottomX,topX`, in the order of the scanline. */
function edgesUp(text: string): SweepEdge {
  const edges = path(text).map(({ x: bottomX, y: topX }) => {
    const triangle = [
      { x: bottomX, y: 8 },
      { x: topX, y: 0 },
      { x: topX + 1, y: 0 },
    ];
    return new SweepEdge(localMinima([triangle])[0]!, 1, true);
  });
  edges.forEach((edge, i) => {
    edge.previous = edges[i - 1] ?? null;
    edge.next = edges[i + 1] ?? null;
  });
  return edges[0]!;
}

describe('crossingsBetween', () => {
  it('finds the crossings from the lowest on the screen up', () => {
    const crossings = crossingsBetween(edgesUp('0,5 4,4 20,30 24,20'), 8, 0);
    expect(crossings.map(({ point }) => point)).toEqual(path('22,5 4,1'));
  });

  it('finds none where the edges keep their order', () => {
    expect(crossingsBetween(edgesUp('0,0 4,8 12,20'), 8, 0)).toEqual([]);
  });

  it('finds none without two edges (edge case)', () => {
    expect(crossingsBetween(null, 8, 0)).toEqual([]);
    expect(crossingsBetween(edgesUp('0,0'), 8, 0)).toEqual([]);
  });

  it('moves each edge to its x at the next scanline', () => {
    const edge = edgesUp('0,16');
    crossingsBetween(edge, 8, 4);
    expect(edge.currentX).toBe(8);
  });

  it('puts the crossing of parallel edges at the next scanline', () => {
    const crossings = crossingsBetween(edgesUp('5,9 4,8'), 8, 0);
    expect(crossings.map(({ point }) => point)).toEqual([{ x: 9, y: 0 }]);
  });
});
