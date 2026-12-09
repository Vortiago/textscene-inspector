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

/** The stored sampler of each back buffer. */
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
export const bothSamplers = (a: StoredSampler, b: StoredSampler): StoredSampler =>
  a === PLAIN_SAMPLER
    ? b
    : {
        anisotropy: Math.max(a.anisotropy, b.anisotropy),
        repeats: a.repeats || b.repeats,
        clamps: a.clamps || b.clamps,
      };

export const isSameSampler = (a: StoredSampler, b: StoredSampler) =>
  a.anisotropy === b.anisotropy && a.repeats === b.repeats && a.clamps === b.clamps;

// One sampler per texture in WebGL 2, one per uniform in Godot (material_storage.cpp:2454-2500).
export const needsClampedTwin = (sampler: StoredSampler): boolean => sampler.repeats && sampler.clamps;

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

/** The texture properties of `sampler`'s clamped twin. */
export function clampedSamplerState({ anisotropy }: StoredSampler) {
  return { anisotropy, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
}
