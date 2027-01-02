import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { patchedFragment, patchedVertex } from '../testing/patchedFragment';
import { CLASSIC_ATLAS_DEPTHS, repeatedDepth } from './atlasDepthMaterials';

describe('repeatedDepth', () => {
  it.each(Object.entries(CLASSIC_ATLAS_DEPTHS))(
    'keeps the %s depth and bias edits on the real three shader',
    (_, source) => {
      const repeated = repeatedDepth(source);
      expect(repeatedDepth(source)).toBe(repeated);
      expect(repeated.customProgramCacheKey()).not.toBe(source.customProgramCacheKey());
      expect(patchedFragment(repeated)).toBe(patchedFragment(source));
      expect(patchedVertex(repeated)).toMatch(/#define\s+modelViewMatrix\s+\w+\[gl_InstanceID\]/);
      expect(patchedVertex(source)).not.toContain('gl_InstanceID');
    }
  );

  it('keeps the pancake and both paraboloid programs distinct', () => {
    const { flattenedSun, sun, paraboloid, mirroredParaboloid } = CLASSIC_ATLAS_DEPTHS;
    const keys = [flattenedSun, sun, paraboloid, mirroredParaboloid].map((source) =>
      repeatedDepth(source).customProgramCacheKey()
    );
    expect(new Set(keys).size).toBe(4);
  });

  it('also reads the member world transform when a cube face writes distance', () => {
    const cube = new THREE.MeshDistanceMaterial();
    const repeated = repeatedDepth(cube);
    expect(repeated).toBeInstanceOf(THREE.MeshDistanceMaterial);
    expect(patchedVertex(repeated)).toMatch(/#define\s+modelMatrix\s+\w+\[gl_InstanceID\]/);
    expect(patchedFragment(repeated)).toBe(patchedFragment(cube));
  });
});
