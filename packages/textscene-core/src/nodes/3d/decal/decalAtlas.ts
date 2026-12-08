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
