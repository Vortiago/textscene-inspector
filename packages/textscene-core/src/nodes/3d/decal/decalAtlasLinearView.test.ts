import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

const MAX_TEXTURE_SIZE = 4096;

/** A `size × size` opaque white RGBA8 texture. */
function dataTexture(size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(
    new Uint8Array(size * size * 4).fill(255),
    size,
    size,
    THREE.RGBAFormat
  );
  texture.needsUpdate = true;
  return texture;
}

/** A fresh module, since the atlas and its linear view live as long as it. */
async function freshAtlas() {
  vi.resetModules();
  return import('./decalAtlas');
}

describe('decalAtlasLinearView', () => {
  it('reads the atlas as stored, with no colour space', async () => {
    const atlas = await freshAtlas();
    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);

    expect(atlas.decalAtlasLinearView().colorSpace).toBe(THREE.NoColorSpace);
  });

  it('answers the same view, unchanged, while the atlas stays at its version', async () => {
    const atlas = await freshAtlas();
    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    const view = atlas.decalAtlasLinearView();
    const version = view.version;

    expect([atlas.decalAtlasLinearView(), view.version]).toEqual([view, version]);
  });

  it('uploads again once the atlas changes, as the same view', async () => {
    const atlas = await freshAtlas();
    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    const view = atlas.decalAtlasLinearView();
    const version = view.version;

    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);

    expect([atlas.decalAtlasLinearView(), view.version > version]).toEqual([view, true]);
  });

  it('takes new storage when the atlas grows', async () => {
    const atlas = await freshAtlas();
    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    const view = atlas.decalAtlasLinearView();
    const disposed = vi.fn();
    view.addEventListener('dispose', disposed);

    atlas.holdDecalTexture(dataTexture(300));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    atlas.decalAtlasLinearView();

    expect(disposed).toHaveBeenCalledTimes(1);
  });

  it('keeps its storage when the atlas changes without growing', async () => {
    const atlas = await freshAtlas();
    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    const view = atlas.decalAtlasLinearView();
    const disposed = vi.fn();
    view.addEventListener('dispose', disposed);

    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    atlas.decalAtlasLinearView();

    expect(disposed).not.toHaveBeenCalled();
  });

  it('holds the size of the grown atlas (edge case)', async () => {
    const atlas = await freshAtlas();
    atlas.holdDecalTexture(dataTexture(64));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);
    atlas.decalAtlasLinearView();

    atlas.holdDecalTexture(dataTexture(300));
    atlas.updateDecalAtlas(MAX_TEXTURE_SIZE);

    expect(atlas.decalAtlasLinearView().image).toMatchObject({ width: 512 });
  });
});
