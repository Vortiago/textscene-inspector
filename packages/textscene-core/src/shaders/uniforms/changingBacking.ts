import type {
  ColorSpace,
  MagnificationTextureFilter,
  MinificationTextureFilter,
  Texture,
  Wrapping,
} from 'three';

/** The sampler state a texture's reader samples it with. */
export interface BackingSampler {
  /** Required: only the reader knows what its sampler reads, whatever the producer tagged. */
  readonly colorSpace: ColorSpace;
  /** Both axes. */
  readonly wrap?: Wrapping;
  readonly filter?: {
    readonly magFilter: MagnificationTextureFilter;
    readonly minFilter: MinificationTextureFilter;
    readonly generateMipmaps: boolean;
    readonly anisotropy: number;
  };
}

/** A texture whose backing changes can apply the authored sampler separately to each backing. */
export const SAMPLE_BACKING = Symbol('sample texture backing');

export interface ChangingTexture extends Texture {
  readonly maySampleMipChain: boolean;
  /** The backing shown now, none before the first. */
  readonly currentPixels: Texture | undefined;
  /** A view that shows each backing through `sampler`; `onCommit` leaves the hold to the caller. */
  [SAMPLE_BACKING](sampler: BackingSampler, onCommit: boolean): Texture;
}

/** The changing textures among `textures`, which may hold arrays with missing elements. */
export function changingTexturesOf(
  textures: Iterable<Texture | readonly (Texture | null)[]>
): ChangingTexture[] {
  const changing: ChangingTexture[] = [];
  for (const value of textures)
    for (const texture of Array.isArray(value) ? value : [value])
      if (texture && hasChangingBacking(texture)) changing.push(texture);
  return changing;
}

/** @perFrame */
export function hasChangingBacking(texture: Texture): texture is ChangingTexture {
  return SAMPLE_BACKING in texture;
}
