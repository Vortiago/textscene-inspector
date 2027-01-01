import * as THREE from 'three';
import type { BackBufferHint } from '../language/shaderTree.js';

/** The anisotropic reads of one stored back buffer, whose sampler three keeps on the texture. */
export interface StoredSampler {
  /** The most samples an anisotropic read takes, 1 for none. */
  readonly anisotropy: number;
  /** Whether an anisotropic read repeats the buffer, which the stored texture then does. */
  readonly repeats: boolean;
  /** Whether an anisotropic read clamps the buffer. */
  readonly clamps: boolean;
}

export type BufferSamplers = Readonly<Record<BackBufferHint, StoredSampler>>;

export const PLAIN_SAMPLER: StoredSampler = { anisotropy: 1, repeats: false, clamps: false };

export const PLAIN_SAMPLERS: BufferSamplers = {
  hint_screen_texture: PLAIN_SAMPLER,
  hint_depth_texture: PLAIN_SAMPLER,
  hint_normal_roughness_texture: PLAIN_SAMPLER,
};

/**
 * One sampler for the anisotropic reads of `a` and `b`.
 * @perFrame
 */
export function bothSamplers(a: StoredSampler, b: StoredSampler): StoredSampler {
  if (isSameSampler(a, b) || isSameSampler(b, PLAIN_SAMPLER)) return a;
  if (isSameSampler(a, PLAIN_SAMPLER)) return b;
  return {
    anisotropy: Math.max(a.anisotropy, b.anisotropy),
    repeats: a.repeats || b.repeats,
    clamps: a.clamps || b.clamps,
  };
}

/** @perFrame */
export const isSameSampler = (a: StoredSampler, b: StoredSampler) =>
  a.anisotropy === b.anisotropy && a.repeats === b.repeats && a.clamps === b.clamps;

/** One sampler per texture in WebGL 2, one per uniform in Godot (material_storage.cpp:2454-2500). */
export const needsClampedTwin = (sampler: StoredSampler): boolean => sampler.repeats && sampler.clamps;

/** Godot's linear anisotropic sampler, which only an anisotropic hint's reads take: the rest fetch texels. */
export const ANISOTROPIC_SAMPLER = {
  minFilter: THREE.LinearMipmapLinearFilter,
  magFilter: THREE.LinearFilter,
} as const;

/**
 * @canonical Apply the stored sampler of a back buffer
 * @perFrame
 */
export function applyStoredSampler(texture: THREE.Texture, { anisotropy, repeats }: StoredSampler): void {
  texture.anisotropy = anisotropy;
  texture.wrapS = texture.wrapT = repeats ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
}
