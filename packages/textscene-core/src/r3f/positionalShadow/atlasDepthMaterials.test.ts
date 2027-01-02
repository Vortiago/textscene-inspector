import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { patchedFragment, patchedUniforms, patchedVertex } from '../testing/patchedFragment';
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
      const original = patchedVertex(source);
      const main = original.search(/\bvoid\s+main\s*\(/);
      expect(main).toBeGreaterThan(0);
      const vertex = patchedVertex(repeated);
      expect(vertex.startsWith(original.slice(0, main))).toBe(true);
      expect(vertex.endsWith(original.slice(main))).toBe(true);
      expect(patchedUniforms(repeated)['godotCasterBias']).toBe(patchedUniforms(source)['godotCasterBias']);
      expect(original).not.toContain('gl_InstanceID');
    }
  );

  it('keeps the pancake and both paraboloid programs distinct', () => {
    const { flattenedSun, sun, paraboloid, mirroredParaboloid } = CLASSIC_ATLAS_DEPTHS;
    const keys = [flattenedSun, sun, paraboloid, mirroredParaboloid].map((source) =>
      repeatedDepth(source).customProgramCacheKey()
    );
    expect(new Set(keys).size).toBe(4);
  });

  it('keeps native depth packing when three draws an explicitly updated spot', () => {
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    const repeated = repeatedDepth(depth);
    expect(repeated).toBeInstanceOf(THREE.MeshDepthMaterial);
    expect((repeated as THREE.MeshDepthMaterial).depthPacking).toBe(depth.depthPacking);
    expect(patchedVertex(repeated)).toMatch(/#define\s+modelViewMatrix\s+\w+\[gl_InstanceID\]/);
    expect(patchedVertex(repeated)).not.toMatch(/#define\s+modelMatrix\b/);
  });

  it('also reads the member world transform when a cube face writes distance', () => {
    const cube = new THREE.MeshDistanceMaterial();
    const repeated = repeatedDepth(cube);
    expect(repeated).toBeInstanceOf(THREE.MeshDistanceMaterial);
    expect(patchedVertex(repeated)).toMatch(/#define\s+modelMatrix\s+\w+\[gl_InstanceID\]/);
    expect(patchedFragment(repeated)).toBe(patchedFragment(cube));
  });
});
