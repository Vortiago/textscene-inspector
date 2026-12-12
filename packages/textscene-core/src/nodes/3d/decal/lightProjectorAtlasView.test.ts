import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { TextureFilterState } from '../../../resources/textures/godotTextureFilter.js';

const MAX_TEXTURE_SIZE = 4096;

const NEAREST: TextureFilterState = {
  magFilter: THREE.NearestFilter,
  minFilter: THREE.NearestFilter,
  generateMipmaps: false,
  anisotropy: 1,
};

function dataTexture(size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(new Uint8Array(size * size * 4).fill(255), size, size);
  texture.needsUpdate = true;
  return texture;
}

/** A fresh module, since the atlas and its views live as long as it. */
async function freshAtlas() {
  vi.resetModules();
  const atlas = await import('./decalAtlas');
  atlas.holdDecalTexture(dataTexture(64));
  atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
  return atlas;
}

describe('lightProjectorAtlasView', () => {
  it('samples the atlas by the light projector filter, leaving the decal filter alone', async () => {
    const atlas = await freshAtlas();
    const view = atlas.lightProjectorAtlasView(NEAREST);

    expect([view.magFilter, atlas.decalAtlasTexture().magFilter]).toEqual([
      THREE.NearestFilter,
      THREE.LinearFilter,
    ]);
  });

  it('reads the pixels of the atlas', async () => {
    const atlas = await freshAtlas();

    expect(atlas.lightProjectorAtlasView(NEAREST).image).toBe(atlas.decalAtlasTexture().image);
  });

  it('is the atlas itself while the two filters match', async () => {
    const atlas = await freshAtlas();
    const atlasTexture = atlas.decalAtlasTexture();
    const { magFilter, minFilter, anisotropy } = atlasTexture;

    expect(atlas.lightProjectorAtlasView({ magFilter, minFilter, anisotropy, generateMipmaps: true })).toBe(
      atlasTexture
    );
  });

  it('uploads its pixels as data, as the atlas does', async () => {
    const atlas = await freshAtlas();

    expect(atlas.lightProjectorAtlasView(NEAREST)).toBeInstanceOf(THREE.DataTexture);
  });

  it('follows the atlas once it changes', async () => {
    const atlas = await freshAtlas();
    const version = atlas.lightProjectorAtlasView(NEAREST).version;

    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);

    expect(atlas.lightProjectorAtlasView(NEAREST).version).toBeGreaterThan(version);
  });
});
