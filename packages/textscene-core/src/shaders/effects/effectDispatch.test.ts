import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { effectDispatch } from './effectDispatch';

describe('effectDispatch', () => {
  it("names each pass by its template, its modes and its order, for the profiler's draw table", () => {
    const dispatch = effectDispatch(
      'effects/luminance_reduce.glsl',
      '\n#define READ_TEXTURE\n'
    )({} as THREE.WebGLRenderer);
    expect(dispatch.draws.map(({ mesh }) => [mesh.name, mesh.material.name])).toEqual(
      dispatch.draws.map((_, index) => ['effects/luminance_reduce.glsl', `READ_TEXTURE pass ${index + 1}`])
    );
  });
});
