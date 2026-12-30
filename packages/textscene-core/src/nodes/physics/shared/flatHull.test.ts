import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { flatHullMesh } from './flatHull';
import { areaByFacing, undirectedEdges } from './godotDebugLines.testkit';

const SQUARE = [0, 0, 0, 2, 0, 0, 2, 2, 0, 0, 2, 0];

function meshOf(...points: number[]) {
  const vertices = Array.from({ length: points.length / 3 }, (_, index) =>
    new THREE.Vector3().fromArray(points, index * 3)
  );
  return flatHullMesh(vertices);
}

describe('flatHullMesh', () => {
  it('draws the rim of a polygon and fills both its sides', () => {
    const { lines, faces } = meshOf(...SQUARE)!;
    expect(undirectedEdges(lines)).toHaveLength(4);
    expect(areaByFacing(faces)).toEqual(['0.000 0.000 -1.000: 4.000', '0.000 0.000 1.000: 4.000']);
  });

  it('draws one line from end to end of collinear points', () => {
    const { lines, faces } = meshOf(1, 1, 1, 0, 0, 0, 3, 3, 3, 2, 2, 2)!;
    expect(undirectedEdges(lines)).toEqual(undirectedEdges([0, 0, 0, 3, 3, 3]));
    expect(faces).toHaveLength(0);
  });

  it('takes a point off the plane by float rounding as on it', () => {
    expect(meshOf(...SQUARE, 1, 1, 1e-6)).toEqual(meshOf(...SQUARE));
  });

  it('draws a thin tilted triangle, whose plane a float rounds off its corners', () => {
    const sliver = [0, 0, 0, -0.66304952, 0.61540127, -0.42620018, -0.3308852, 0.3084622, -0.21299545];
    expect(undirectedEdges(meshOf(...sliver)!.lines)).toHaveLength(3);
  });

  it('gives null for points that span a volume', () => {
    expect(meshOf(...SQUARE, 1, 1, 0.01)).toBeNull();
  });

  it.each([[[]], [[1, 2, 3]]])('draws nothing for the points %j', (points) => {
    expect(meshOf(...points)).toEqual({ lines: new Float32Array(0), faces: new Float32Array(0) });
  });
});
