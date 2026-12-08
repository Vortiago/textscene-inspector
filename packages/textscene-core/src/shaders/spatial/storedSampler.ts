import * as THREE from 'three';

/** The sampler a stored back buffer takes for its anisotropic reads, which three keeps on the texture. */
export interface StoredSampler {
  /** The most samples an anisotropic read takes, 1 for none. */
  readonly anisotropy: number;
  /** Whether an anisotropic read repeats the buffer. A frame with both kinds repeats for both. */
  readonly repeats: boolean;
}

export const PLAIN_SAMPLER: StoredSampler = { anisotropy: 1, repeats: false };

/**
 * One sampler for the anisotropic reads of `a` and `b`.
 * @perFrame
 */
export const bothSamplers = (a: StoredSampler, b: StoredSampler): StoredSampler => ({
  anisotropy: Math.max(a.anisotropy, b.anisotropy),
  repeats: a.repeats || b.repeats,
});

export const isSameSampler = (a: StoredSampler, b: StoredSampler) =>
  a.anisotropy === b.anisotropy && a.repeats === b.repeats;

/** Godot's linear anisotropic sampler, which only an anisotropic hint's reads take: the rest fetch texels. */
export const ANISOTROPIC_SAMPLER = {
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
} as const;

/** The texture properties three makes `sampler` from. */
export function storedSamplerState({ anisotropy, repeats }: StoredSampler) {
  const wrap = repeats ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  return { anisotropy, wrapS: wrap, wrapT: wrap };
}
