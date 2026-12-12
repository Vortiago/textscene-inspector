import type * as THREE from 'three';
import type { ShadowCast } from '../../pipeline/shadowCasters.js';

/** A spot light, a sun with each colour and pancake, and each half of a paraboloid. */
export type AtlasDepthKind =
  'spot' | 'sun' | 'flattenedSun' | 'floatSun' | 'flattenedFloatSun' | 'paraboloid' | 'mirroredParaboloid';

const PROJECTED: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: false };
const FLATTENED: ShadowCast = { ...PROJECTED, usesPancake: true };
const FLOAT: ShadowCast = { ...PROJECTED, atlasColour: 'float' };

export const CAST_OF_DEPTH: Readonly<Record<AtlasDepthKind, ShadowCast>> = {
  spot: PROJECTED,
  sun: PROJECTED,
  flattenedSun: FLATTENED,
  floatSun: FLOAT,
  flattenedFloatSun: { ...FLOAT, usesPancake: true },
  paraboloid: { ...PROJECTED, paraboloidSide: 1 },
  mirroredParaboloid: { ...PROJECTED, paraboloidSide: -1 },
};

/** The cast of an omni light's cube face, whose copy reads the cube's depth and none of its colour. */
export const CUBE_FACE_CAST = PROJECTED;

/** The drawn sun's caster bias. Written only by `atlasDepthPass.ts`'s `drawBiasedApart`, else zero. */
export const sunCasterBias: THREE.IUniform<number> = { value: 0 };
