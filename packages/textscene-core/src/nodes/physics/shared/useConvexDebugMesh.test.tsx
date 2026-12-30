import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { FLOATS_PER_SEGMENT, FLOATS_PER_TRIANGLE } from '../../../godot/math/vector';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';
import { convexShapePoints, useConvexDebugMesh } from './useConvexDebugMesh';

const tetrahedron = () => Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1);
const pyramid = () => Float32Array.of(0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1);

function mountHook(initialProps: Float32Array) {
  const { loader } = createFakeResourceLoader();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>
  );
  return renderHook(useConvexDebugMesh, { initialProps, wrapper });
}

describe('useConvexDebugMesh', () => {
  it('gives the edges and the faces of the hull once the builder loads', async () => {
    const { result } = mountHook(pyramid());
    await waitFor(() => expect(result.current).not.toBeNull());
    expect(result.current!.lines).toHaveLength(8 * FLOATS_PER_SEGMENT);
    expect(result.current!.faces).toHaveLength(6 * FLOATS_PER_TRIANGLE);
  });

  it('keeps the mesh of one array of points and builds another for a new one', async () => {
    const points = tetrahedron();
    const { result, rerender } = mountHook(points);
    await waitFor(() => expect(result.current).not.toBeNull());
    const first = result.current;
    rerender(points);
    expect(result.current).toBe(first);
    rerender(tetrahedron());
    expect(result.current).not.toBe(first);
  });

  it('gives an empty mesh for a shape with one point', async () => {
    const { result } = mountHook(Float32Array.of(1, 2, 3));
    await waitFor(() =>
      expect(result.current).toEqual({ lines: new Float32Array(0), faces: new Float32Array(0) })
    );
  });
});

describe('convexShapePoints', () => {
  const convex = (data: Record<string, string>): Shape3DResource => ({ type: 'ConvexPolygonShape3D', data });
  const point = { points: 'PackedVector3Array(1, 2, 3)' };

  it('decodes the points of the shape', () => {
    expect(convexShapePoints(convex(point))).toEqual(Float32Array.of(1, 2, 3));
  });

  it('gives the same array for the same shape', () => {
    const shape = convex(point);
    expect(convexShapePoints(shape)).toBe(convexShapePoints(shape));
  });

  it('gives no point for a shape that stores none', () => {
    expect(convexShapePoints(convex({}))).toEqual(new Float32Array());
  });
});
