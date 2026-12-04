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
  release: releaseDecalTexture,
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

/**
 * The atlas's bytes as stored, Godot's `decal_atlas` beside the sRGB `decal_atlas_srgb`. WebGL 2 has
 * no texture views, so this is a second upload: its own source, as three uploads a shared source once.
 */
export function decalAtlasLinearView(): THREE.DataTexture {
  const atlasTexture = decalAtlasTexture();
  if (linearViewVersion === atlasTexture.version) return linearView;
  const { source } = linearView;
  linearView.copy(atlasTexture);
  linearView.source = source;
  source.data = atlasTexture.image;
  linearView.colorSpace = THREE.NoColorSpace;
  linearView.needsUpdate = true;
  linearViewVersion = atlasTexture.version;
  return linearView;
}
