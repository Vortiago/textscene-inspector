import { renderHook } from '@testing-library/react';
import * as THREE from 'three';
import { expect, it, vi } from 'vitest';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { useCanvasShaderMaps } from './useCanvasShaderMaps';

const normalMap = vi.hoisted(() => ({ texture: null as THREE.Texture | null, isArriving: true }));
vi.mock('../../resources/useTexture2D', () => ({
  useTexture2DRid: (reference: object | null) =>
    reference ? normalMap : { texture: null, isArriving: false },
}));

const SAMPLER = { filter: 0, repeat: 0 };
const NORMAL_ONLY: CanvasItemTexture = {
  sampler: SAMPLER,
  slot: {
    texture: {
      specularColor: { r: 1, g: 1, b: 1, a: 1 },
      specularShininess: 1,
      textureFilter: 0,
      textureRepeat: 0,
    },
    normalTexture: {
      ref: 'res://normal.tres',
      resources: { externalResources: [], internalResources: [] },
      isHeldLocally: true,
    },
    specularTexture: null,
  },
};
const lackingWith = (texture: THREE.Texture | null) => {
  normalMap.texture = texture;
  return renderHook(() => useCanvasShaderMaps(NORMAL_ONLY)).result.current.lacking;
};

it('lacks a map that arrives for the first time', () => {
  expect(lackingWith(null)).toEqual({ normal: true, specular: false });
});

it('does not lack a map whose last build stays while it builds again', () => {
  expect(lackingWith(new THREE.Texture())).toEqual({ normal: false, specular: false });
});
