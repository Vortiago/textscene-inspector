/**
 * The Texture2D slots an Environment holds, each a reference the decode handed on. The reference
 * carries whether every holder from the node's property down to it is local to scene, which
 * decides whether Godot sets a ViewportTexture up (`packed_scene.cpp:701-704`,
 * `core/io/resource.cpp:497-503`).
 */

import { useMemo } from 'react';
import { useTexture2DRid } from '../../../resources/useTexture2D';
import { useTexture3DState } from '../../../resources/useTexture3D';
import type { ColorCorrectionLut, ToneMapTexture } from '../../../r3f/environment/passToneMap';
import { glowParamsFor, samplesGlowMap } from '../../../resources/environment/godotGlow';
import type { EnvironmentSettings } from '../../../resources/environment/types';
import { mayName, type ResourceKind, type ScopedReference } from '../../../resources/reading';
import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';

const SAVED_TEXTURE_3D: ResourceKind<never> = {
  name: 'Texture3D',
  accepts: (type) => descendsFromClass(type, 'Texture3D'),
  decode: () => null,
};
const DECLARED_TEXTURE_3D = { ...SAVED_TEXTURE_3D, readsFilesWhole: true };

/**
 * The texture `glow_map` names, in its raw view (`renderer_scene_render_rd.cpp:707`). Null while it
 * loads, and when the composite samples no map, so an unsampled map never loads.
 */
export function useGlowMap(
  settings: EnvironmentSettings | null,
  glowMap: ScopedReference | null
): ToneMapTexture | null {
  const isSampled = useMemo(() => {
    const glow = settings && glowParamsFor(settings);
    return !!glow && samplesGlowMap(glow);
  }, [settings]);
  const { texture, textureOwner } = useTexture2DRid(isSampled ? glowMap : null, 'plain', {
    drawBase: false,
    keepFileOwner: true,
  });
  return useMemo(
    () => texture && { texture, textureOwner: textureOwner ?? texture },
    [texture, textureOwner]
  );
}

/** The `adjustment_color_correction` texture (`renderer_scene_render_rd.cpp:751`), null while it loads. */
export function useColorCorrection(
  settings: EnvironmentSettings | null,
  reference: ScopedReference | null
): ColorCorrectionLut | null {
  const sampled = settings?.adjustments ? reference : null;
  // A saved class can change on reload. Only imports need the declaration hint (environment.cpp:1074).
  const isFlat = useMemo(
    () => sampled !== null && !mayName(sampled, SAVED_TEXTURE_3D) && !mayName(sampled, DECLARED_TEXTURE_3D),
    [sampled]
  );
  const volume = useTexture3DState(isFlat ? null : sampled);
  const { texture: flat, textureOwner } = useTexture2DRid(
    isFlat || volume.isMissing ? sampled : null,
    'plain',
    {
      drawBase: true,
      keepFileOwner: true,
    }
  );
  return useMemo(() => {
    if (volume.texture)
      return { texture: volume.texture, textureOwner: volume.texture, isOneDimensional: false };
    return flat && { texture: flat, textureOwner: textureOwner ?? flat, isOneDimensional: true };
  }, [volume.texture, flat, textureOwner]);
}
