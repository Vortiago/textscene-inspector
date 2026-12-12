import * as THREE from 'three';
import type { TextureFilterState } from '../../../resources/textures/godotTextureFilter.js';
import { decalAtlasSlot } from '../../../r3f/decal/decalSlots.js';
import { releasedOnUnmount } from '../../../r3f/sharedTexture.js';
import { fractionOfAtlas } from '../../../r3f/textureAtlas/atlasFraction.js';
import { createTextureAtlas } from '../../../r3f/textureAtlas/textureAtlas.js';
import { packDecalAtlas } from './decalAtlasLayout.js';
import { decalAtlasLevels } from './decalAtlasLevels.js';

const atlas = createTextureAtlas(
  {
    name: 'DecalAtlas',
    colorSpace: THREE.SRGBColorSpace,
    pack: packDecalAtlas,
    place: fractionOfAtlas,
    levels: decalAtlasLevels,
  },
  decalAtlasSlot.userData
);

export const {
  texture: decalAtlasTexture,
  hold: holdDecalTexture,
  holdPanorama: holdDecalPanorama,
  release: releaseDecalTexture,
  releasePanorama: releaseDecalPanorama,
  placement: decalAtlasRect,
  update: updateDecalAtlas,
} = atlas;

/** @perFrame */
export function setDecalAtlasFilter({ magFilter, minFilter, anisotropy }: TextureFilterState): void {
  const atlasTexture = decalAtlasTexture();
  if (
    atlasTexture.magFilter === magFilter &&
    atlasTexture.minFilter === minFilter &&
    atlasTexture.anisotropy === anisotropy
  )
    return;
  atlasTexture.magFilter = magFilter;
  atlasTexture.minFilter = minFilter;
  atlasTexture.anisotropy = anisotropy;
  atlasTexture.needsUpdate = true;
}

/** Written only by `decalAtlasLinearView`, which keeps it at the atlas's version. */
const linearView = releasedOnUnmount(new THREE.DataTexture());
let linearViewVersion = -1;

/** Godot's `decal_atlas`. WebGL 2 has no texture views, so this is a second upload. */
export function decalAtlasLinearView(): THREE.DataTexture {
  const atlasTexture = decalAtlasTexture();
  if (linearViewVersion === atlasTexture.version) return linearView;
  const { source } = linearView;
  // three allocates a texture's storage once, so an atlas that grows takes new storage.
  const held = source.data as { width?: number; height?: number } | null;
  if (held?.width !== atlasTexture.image.width || held?.height !== atlasTexture.image.height)
    linearView.dispose();
  linearView.copy(atlasTexture);
  linearView.source = source;
  source.data = atlasTexture.image;
  linearView.colorSpace = THREE.NoColorSpace;
  linearView.needsUpdate = true;
  linearViewVersion = atlasTexture.version;
  return linearView;
}

/** Written only by `lightProjectorAtlasView`, which keeps it at the atlas version and the filter given. */
const projectorView = releasedOnUnmount(new THREE.DataTexture());
let projectorViewVersion = -1;
let projectorViewFilter: TextureFilterState | undefined;

const samplesBy = (texture: THREE.Texture, { magFilter, minFilter, anisotropy }: TextureFilterState) =>
  texture.magFilter === magFilter && texture.minFilter === minFilter && texture.anisotropy === anisotropy;

/**
 * The decal atlas sampled by `filter`: `light_projector_sampler` (`render_forward_clustered.cpp:3461`).
 * @perFrame
 */
export function lightProjectorAtlasView(filter: TextureFilterState): THREE.Texture {
  const atlasTexture = decalAtlasTexture();
  if (samplesBy(atlasTexture, filter)) return atlasTexture;
  if (projectorViewVersion === atlasTexture.version && projectorViewFilter === filter) return projectorView;
  // Its own source: three uploads a source once a version, to whichever texture of it binds first.
  const { source } = projectorView;
  const held = source.data as { width?: number; height?: number } | null;
  // three allocates a texture's storage once, so an atlas that grows takes new storage.
  if (held?.width !== atlasTexture.image.width || held?.height !== atlasTexture.image.height)
    projectorView.dispose();
  projectorView.copy(atlasTexture);
  projectorView.source = source;
  source.data = atlasTexture.image;
  projectorView.magFilter = filter.magFilter;
  projectorView.minFilter = filter.minFilter;
  projectorView.anisotropy = filter.anisotropy;
  projectorView.needsUpdate = true;
  projectorViewVersion = atlasTexture.version;
  projectorViewFilter = filter;
  return projectorView;
}
