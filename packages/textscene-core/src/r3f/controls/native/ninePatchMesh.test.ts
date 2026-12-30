import { describe, expect, it } from 'vitest';
import { texturedGeometry } from './ninePatchMesh';

describe('texturedGeometry', () => {
  const triangle = texturedGeometry({
    positions: [0, 0, 0, 4, 0, 0, 4, -4, 0],
    uvs: [0, 1, 1, 1, 1, 0],
    indices: [0, 2, 1],
  });

  it('holds a point of three numbers for each vertex', () => {
    expect([...triangle.getAttribute('position').array]).toEqual([0, 0, 0, 4, 0, 0, 4, -4, 0]);
    expect(triangle.getAttribute('position').itemSize).toBe(3);
  });

  it('holds a uv of two numbers for each vertex', () => {
    expect([...triangle.getAttribute('uv').array]).toEqual([0, 1, 1, 1, 1, 0]);
    expect(triangle.getAttribute('uv').itemSize).toBe(2);
  });

  it('draws the corners in the order of the indices', () => {
    expect([...triangle.getIndex()!.array]).toEqual([0, 2, 1]);
  });
});
