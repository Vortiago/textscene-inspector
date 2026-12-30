/**
 * Whether the bones of a mesh reach past its skin: Godot draws nothing of a mesh whose every surface
 * addresses more bones than the skin binds (`mesh_storage.cpp:729-730`).
 */

import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { godotSurfacesGeometry } from '../../resources/meshes/godotSurface';
import { identityTransform3D } from '../../godot/math/transform3d';
import { isOutgrownBySkin, useBoneSkeleton } from './skinSkeleton';

/**
 * A skinned surface of one triangle and one vertex that no triangle draws. `highest` is the highest
 * bone index of the triangle, and `unusedHighest` that of the vertex no triangle draws.
 */
function skinnedSurface(highest: number, unusedHighest = 0) {
  const bones = new Uint16Array(16);
  bones[0] = highest;
  bones[12] = unusedHighest;
  return {
    positions: new Float32Array(12),
    bones: { indices: bones, weights: new Float32Array(16) },
    indices: [0, 1, 2],
  };
}

describe('isOutgrownBySkin', () => {
  it('is false while the skin binds every bone the surface addresses', () => {
    expect(isOutgrownBySkin(godotSurfacesGeometry([skinnedSurface(2)]), 3)).toBe(false);
  });

  it('is true when the surface addresses a bone past the last bind', () => {
    expect(isOutgrownBySkin(godotSurfacesGeometry([skinnedSurface(3)]), 3)).toBe(true);
  });

  it('counts a vertex that no triangle draws, as Godot counts the whole surface array', () => {
    expect(isOutgrownBySkin(godotSurfacesGeometry([skinnedSurface(0, 5)]), 3)).toBe(true);
  });

  it('is false for a skin with no bind, whose vertices collapse instead (mesh_storage.cpp:716)', () => {
    expect(isOutgrownBySkin(godotSurfacesGeometry([skinnedSurface(5)]), 0)).toBe(false);
  });

  it('is false where the geometry has no bone arrays', () => {
    expect(isOutgrownBySkin(new THREE.BoxGeometry(), 1)).toBe(false);
    expect(isOutgrownBySkin(undefined, 1)).toBe(false);
  });

  it('is false while one surface still fits the skin, which keeps the instance bounds', () => {
    const geometry = godotSurfacesGeometry([skinnedSurface(5), skinnedSurface(1)]);

    expect(isOutgrownBySkin(geometry, 3)).toBe(false);
  });

  it('is true when every surface reaches past the skin', () => {
    const geometry = godotSurfacesGeometry([skinnedSurface(5), skinnedSurface(4)]);

    expect(isOutgrownBySkin(geometry, 3)).toBe(true);
  });
});

describe('useBoneSkeleton', () => {
  /** A skin that moves each vertex `x` along x. */
  function skinAt(x: number) {
    const matrix = { ...identityTransform3D(), origin: { x, y: 0, z: 0 } };
    return { matrices: [matrix], matricesUnder: () => [matrix], skeletonPath: 'Root/Skeleton3D' };
  }

  it('gives each bone the matrix of its bind', () => {
    const { result } = renderHook(() => useBoneSkeleton(1, skinAt(3)));
    expect(result.current!.boneMatrices![12]).toBe(3);
  });

  it('collapses a bone past the last bind', () => {
    const { result } = renderHook(() => useBoneSkeleton(2, skinAt(3)));
    expect(Array.from(result.current!.boneMatrices!.subarray(16, 32))).toEqual(new Array(16).fill(0));
  });

  it('keeps the skeleton while the skin holds the same matrices', () => {
    const { result, rerender } = renderHook(({ x }) => useBoneSkeleton(1, skinAt(x)), {
      initialProps: { x: 3 },
    });
    const first = result.current;
    rerender({ x: 3 });
    expect(result.current).toBe(first);
    rerender({ x: 4 });
    expect(result.current).not.toBe(first);
  });

  it('is null for no bone and for no skin', () => {
    expect(renderHook(() => useBoneSkeleton(0, skinAt(3))).result.current).toBeNull();
    expect(renderHook(() => useBoneSkeleton(1, undefined)).result.current).toBeNull();
  });
});
