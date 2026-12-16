import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import type { ImageSize } from '../../resources/formats/image/imagePixels.js';
import type { MipLevel } from '../../resources/processing/mipChain.js';
import type { AtlasRect } from '../../resources/textures/atlastexture/types.js';
import { markAtlasPlacement } from '../../resources/textures/texelOrigin.js';
import { releasedOnUnmount } from '../sharedTexture.js';
import { AtlasHolders } from './atlasHolders.js';
import { AtlasTexture, holdAtlasLevels } from './atlasTexture.js';
import type { AtlasLayout } from './fitAtlas.js';
import { readableTextures, type GodotImage } from './godotImage.js';
import { panoramaToDualParaboloid } from './panoramaToDualParaboloid.js';

interface AtlasFormat<Placement> {
  name: string;
  colorSpace: THREE.ColorSpace;
  pack(sizes: readonly ImageSize[], limit: number): AtlasLayout;
  place(rect: AtlasRect, layout: AtlasLayout): Placement;
  levels(layout: AtlasLayout, images: readonly GodotImage[], reusable: readonly MipLevel[]): MipLevel[];
}

interface AtlasState<Placement> {
  holders: AtlasHolders;
  placements: Map<THREE.Texture, Placement>;
  leftTexturesOut: boolean;
  previousLimit?: number;
}

type OwnedAtlas<Placement> = THREE.DataTexture & { atlasState?: AtlasState<Placement> };

/**
 * @canonical The texture, holders and placements of a shared texture atlas
 * @notPerFrame each atlas module creates its atlas once, at load
 */
export function createTextureAtlas<Placement>(
  format: AtlasFormat<Placement>,
  slot: { atlasTexture?: THREE.DataTexture }
) {
  const texture: OwnedAtlas<Placement> = releasedOnUnmount(
    (slot.atlasTexture ??= new AtlasTexture(format.name, format.colorSpace))
  );
  // A reloaded module shares the live holders with the release callbacks of the previous module.
  const state: AtlasState<Placement> = (texture.atlasState ??= {
    holders: new AtlasHolders(),
    placements: new Map(),
    leftTexturesOut: false,
  });
  const { holders, placements } = state;
  holders.markChanged();

  /** @perFrame */
  function update(maxTextureSize: number): void {
    if (
      maxTextureSize !== state.previousLimit &&
      (state.leftTexturesOut || Math.max(texture.image.width, texture.image.height) > maxTextureSize)
    ) {
      holders.markChanged();
    }
    const changed = holders.takeChanged();
    if (changed) repack(changed, maxTextureSize);
  }

  /**
   * Packs the textures `changed` and holds the atlas levels they make.
   * @notPerFrame an atlas repacks only when a holder changed
   */
  function repack(changed: readonly THREE.Texture[], maxTextureSize: number): void {
    const readable = readableTextures(changed);
    const images = readable.map(({ texture, image }) =>
      holders.isPanorama(texture) ? panoramaToDualParaboloid(image) : image
    );
    const layout = format.pack(images, maxTextureSize);
    const { wanted } = layout;
    const count = layout.rects.length;
    if (wanted) {
      logger.warn(
        `[${format.name}] The atlas needs ${wanted.width}x${wanted.height} texels. The GPU limit is ${maxTextureSize}. ` +
          `${images.length - count} textures stay out.`
      );
    }
    images.length = count;
    holdAtlasLevels(texture, format.levels(layout, images, texture.mipmaps as MipLevel[]));
    placements.clear();
    layout.rects.forEach((rect, index) => {
      const { texture, source } = readable[index]!;
      const placement = format.place(rect, layout);
      placements.set(texture, placement);
      markAtlasPlacement(placement, source);
    });
    state.leftTexturesOut = wanted !== undefined;
    state.previousLimit = maxTextureSize;
  }

  /** Forgets the place of `source`, which its last holder let go. */
  function left(source: THREE.Texture): void {
    placements.delete(source);
    if (state.leftTexturesOut) holders.markChanged();
  }

  return {
    texture(): THREE.DataTexture {
      if (texture.mipmaps.length === 0)
        holdAtlasLevels(texture, format.levels(format.pack([], Infinity), [], []));
      return texture;
    },
    hold(source: THREE.Texture): void {
      holders.hold(source);
    },
    holdPanorama(source: THREE.Texture): void {
      holders.holdPanorama(source);
    },
    release(source: THREE.Texture): void {
      if (holders.release(source)) left(source);
    },
    releasePanorama(source: THREE.Texture): void {
      if (holders.releasePanorama(source)) left(source);
    },
    placement(source: THREE.Texture): Placement | undefined {
      return placements.get(source);
    },
    update,
  };
}
