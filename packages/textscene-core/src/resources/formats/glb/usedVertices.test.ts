import { describe, expect, it } from 'vitest';
import { usedVertices } from './usedVertices';

describe('usedVertices', () => {
  it('keeps the vertices the indices name, ascending, and numbers each among them', () => {
    const { sources, inputVertexOf } = usedVertices([4, 1, 4, 2], 5);

    expect(Array.from(sources)).toEqual([1, 2, 4]);
    expect([inputVertexOf[1], inputVertexOf[2], inputVertexOf[4]]).toEqual([0, 1, 2]);
  });

  it('marks an unused vertex negative', () => {
    expect(usedVertices([1], 2).inputVertexOf[0]).toBeLessThan(0);
  });
});
