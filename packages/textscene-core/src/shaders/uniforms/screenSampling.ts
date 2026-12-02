import type { Vec4 } from '../tslTypes.js';
import type { SamplerSettings } from './samplerTextures.js';
import { samplerState, type ProjectSampling } from './samplerState.js';

/** The uniform's filter and repeat, which the read applies itself over a buffer stored nearest. */
export interface ScreenSampling {
  readonly isNearest: boolean;
  readonly repeats: boolean;
  /** A mipmap filter: Godot's sampler then reads past level 0 (`material_storage.cpp:2475`). */
  readonly readsLevels: boolean;
  /** `use_nearest_mipmap_filter`: a mipmap filter picks one level, not a blend of two. */
  readonly picksNearestLevel: boolean;
  /** The most samples an anisotropic filter reads, 1 for any other filter. */
  readonly anisotropy: number;
}

export function screenSamplingOf(settings: SamplerSettings, project: ProjectSampling): ScreenSampling {
  return {
    isNearest: settings.filter.startsWith('filter_nearest'),
    repeats: settings.repeat === 'repeat_enable',
    readsLevels: settings.filter.includes('mipmap'),
    picksNearestLevel: project.useNearestMipmapFilter,
    anisotropy: samplerState(settings, 2, project).anisotropy,
  };
}

/** Whether three gives a stored buffer's sampler the read's anisotropy (r187 `WebGLTextures.js:756-757`). */
export const readsThroughStoredSampler = (sampling: ScreenSampling): boolean =>
  sampling.anisotropy > 1 && !sampling.isNearest && !sampling.picksNearestLevel;

/** What a back buffer's texture holds beside Godot's texels. */
export interface BufferStore {
  /** The levels the texture holds: Godot's halvings down to 1 by 1, or its base alone. */
  readonly levels: 'halvings' | 'base';
  /** Whether a read past level 0 finds the level, or only Godot counts it. */
  readonly readsStoredLevels: boolean;
  /** Each texel as Godot stores it, from the texel the texture holds. */
  readonly decode?: (texel: Vec4) => Vec4;
  /** What Godot's compiler wraps a sampling call in, past the call's own read. */
  readonly wrapCall?: (call: Vec4) => Vec4;
  /** Whether the stored texture samples with Godot's linear anisotropic sampler, as no hand filter does. */
  readonly hasAnisotropicSampler?: boolean;
  /** Whether the texture holds floats, which filter only with `OES_texture_float_linear`. */
  readonly holdsFloats?: boolean;
}

/** Whether an implicit read of `store` takes the GPU's anisotropic sampler, not the hand filter. */
export const readsThroughGpuSampler = (
  store: BufferStore,
  sampling: ScreenSampling,
  filtersFloats: boolean
): boolean =>
  store.hasAnisotropicSampler === true &&
  (store.holdsFloats !== true || filtersFloats) &&
  readsThroughStoredSampler(sampling);
