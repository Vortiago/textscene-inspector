import { describe, expect, it } from 'vitest';
import { occluderEdges } from './occluderEdges';

describe('occluderEdges', () => {
  it('closes a closed polygon with the edge back to its first point', () => {
    expect(Array.from(occluderEdges([0, 0, 10, 0, 10, 5], true)!)).toEqual([
      0, 0, 10, 0, 10, 0, 10, 5, 10, 5, 0, 0,
    ]);
  });

  it('leaves an open polyline open, in Godot y-down coordinates as given', () => {
    expect(Array.from(occluderEdges([0, 0, 10, -5], false)!)).toEqual([0, 0, 10, -5]);
  });

  it('gives null under two whole points, ignoring a dangling coordinate', () => {
    expect(occluderEdges([1, 2, 3], true)).toBeNull();
  });
});
