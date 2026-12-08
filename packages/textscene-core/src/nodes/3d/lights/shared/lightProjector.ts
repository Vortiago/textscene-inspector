import {
  holdDecalPanorama,
  holdDecalTexture,
  releaseDecalPanorama,
  releaseDecalTexture,
} from '../../decal/decalAtlas';
import { useHeldTexture } from '../../../../r3f/textureAtlas/useHeldTexture';

// An omni light's projector is a panorama, which the atlas copies as two paraboloids (light_storage.cpp:251).
export const useOmniProjector = (reference: string | undefined) =>
  useHeldTexture(reference, 'plain', holdDecalPanorama, releaseDecalPanorama);

export const useSpotProjector = (reference: string | undefined) =>
  useHeldTexture(reference, 'plain', holdDecalTexture, releaseDecalTexture);
