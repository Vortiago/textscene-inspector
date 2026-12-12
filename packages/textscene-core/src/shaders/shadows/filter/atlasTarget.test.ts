import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { AtlasColourTexture } from './atlasColourTexture';
import { AtlasDepthTexture } from './atlasDepthTexture';
import { createShadowAtlas } from './atlasTarget';

describe('createShadowAtlas', () => {
  const atlasDepth = {
    name: 'TestAtlas',
    size: 32,
    type: THREE.UnsignedShortType,
    compare: THREE.LessCompare,
  };

  it('builds a square target of the atlas depth and its colour copy', () => {
    const atlas = createShadowAtlas(atlasDepth);
    expect([atlas.width, atlas.height, atlas.texture.name, atlas.depthTexture!.name]).toEqual([
      32,
      32,
      'TestAtlasColour',
      'TestAtlas',
    ]);
  });

  it('gives the target the shared atlas textures', () => {
    const atlas = createShadowAtlas(atlasDepth);
    expect([
      atlas.texture instanceof AtlasColourTexture,
      atlas.depthTexture instanceof AtlasDepthTexture,
    ]).toEqual([true, true]);
  });
});
