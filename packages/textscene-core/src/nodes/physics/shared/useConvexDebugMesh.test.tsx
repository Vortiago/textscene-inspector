import { describe, expect, it } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { FLOATS_PER_SEGMENT, FLOATS_PER_TRIANGLE } from '../../../godot/math/vector';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { useConvexDebugMesh } from './useConvexDebugMesh';

const convex = (points: string): Shape3DResource => ({
  type: 'ConvexPolygonShape3D',
  data: { points: `PackedVector3Array(${points})` },
});

const tetrahedron = () => convex('0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1');
const pyramid = () => convex('0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1');

function mountHook(initialProps: Shape3DResource) {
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

  it('keeps the mesh of one shape and builds another for a new shape', async () => {
    const shape = tetrahedron();
    const { result, rerender } = mountHook(shape);
    await waitFor(() => expect(result.current).not.toBeNull());
    const first = result.current;
    rerender(shape);
    expect(result.current).toBe(first);
    rerender(tetrahedron());
    expect(result.current).not.toBe(first);
  });

  it('gives an empty mesh for a shape with one point', async () => {
    const { result } = mountHook(convex('1, 2, 3'));
    await waitFor(() =>
      expect(result.current).toEqual({ lines: new Float32Array(0), faces: new Float32Array(0) })
    );
  });
});
