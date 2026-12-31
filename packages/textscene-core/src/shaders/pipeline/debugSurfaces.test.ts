import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  drawnMaterialOf,
  drawWithDebugSurfaces,
  replacedMaterialOf,
  setDebugReplacements,
  type BuiltReplacement,
} from './debugSurfaces.js';

const built = (): BuiltReplacement => ({ material: new THREE.MeshBasicMaterial(), dispose: () => {} });

describe('setDebugReplacements', () => {
  it('builds each replacement once, at its first draw', () => {
    const surface = new THREE.MeshBasicMaterial();
    const build = vi.fn(built);
    setDebugReplacements(surface, build);
    expect(build).not.toHaveBeenCalled();
    drawWithDebugSurfaces('lighting', drawnMaterialOf, surface);
    drawWithDebugSurfaces('lighting', drawnMaterialOf, surface);
    expect(build.mock.calls).toEqual([['lighting']]);
  });

  it('disposes the replacements with the surface', () => {
    const surface = new THREE.MeshBasicMaterial();
    const dispose = vi.fn();
    setDebugReplacements(surface, () => ({ ...built(), dispose }));
    drawWithDebugSurfaces('overdraw', drawnMaterialOf, surface);
    surface.dispose();
    expect(dispose).toHaveBeenCalledOnce();
  });
});

describe('replacedMaterialOf', () => {
  it('gives the surface a replacement stands in for, and any other material itself', () => {
    const surface = new THREE.MeshBasicMaterial();
    setDebugReplacements(surface, built);
    const replacement = drawWithDebugSurfaces('lighting', drawnMaterialOf, surface);
    expect(replacedMaterialOf(replacement)).toBe(surface);
    expect(replacedMaterialOf(surface)).toBe(surface);
  });
});

describe('drawWithDebugSurfaces', () => {
  it('ends its mode when the draw throws (error case)', () => {
    const surface = new THREE.MeshBasicMaterial();
    setDebugReplacements(surface, built);
    const fail = () => {
      throw new Error('a draw that fails');
    };
    expect(() => drawWithDebugSurfaces('lighting', fail, undefined)).toThrow('a draw that fails');
    expect(drawnMaterialOf(surface)).toBe(surface);
  });
});
