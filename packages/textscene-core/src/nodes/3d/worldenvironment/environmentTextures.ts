/**
 * The Texture2D slots an Environment holds, each a reference the decode handed on. The reference
 * carries whether every holder from the node's property down to it is local to scene, which
 * decides whether Godot sets a ViewportTexture up (`packed_scene.cpp:701-704`,
 * `core/io/resource.cpp:497-503`).
 */

import { useMemo } from 'react';
import type * as THREE from 'three';
import { useTexture2D, useTexture2DRid } from '../../../resources/useTexture2D';
import { useTexture3DState } from '../../../resources/useTexture3D';
import type { ColorCorrectionLut } from '../../../r3f/environment/passToneMap';
import { glowParamsFor, samplesGlowMap } from '../../../resources/environment/godotGlow';
import type { EnvironmentSettings } from '../../../resources/environment/types';
import { mayName, type ResourceKind, type ScopedReference } from '../../../resources/reading';
import { TEXTURE_3D } from '../../../resources/textures/texture3d/kind';
import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';

/** A Texture3D by stated class: a kind reading files whole holds a file under its `[ext_resource]` type. */
const DECLARED_TEXTURE_3D: ResourceKind<never> = {
  name: 'Texture3D by its stated class',
  accepts: (type) => TEXTURE_3D.accepts(type) || descendsFromClass(type, 'Texture3D'),
  readsFilesWhole: true,
  decode: () => null,
};

/**
 * The texture `glow_map` names, in its raw view (`renderer_scene_render_rd.cpp:707`). Null while it
 * loads, and when the composite samples no map, so an unsampled map never loads.
 */
export function useGlowMap(
  settings: EnvironmentSettings | null,
  glowMap: ScopedReference | null
): THREE.Texture | null {
  const isSampled = useMemo(() => {
    const glow = settings && glowParamsFor(settings);
    return !!glow && samplesGlowMap(glow);
  }, [settings]);
  return useTexture2DRid(isSampled ? glowMap : null, 'plain', { drawBase: false }).texture;
}

/** The `adjustment_color_correction` texture (`renderer_scene_render_rd.cpp:751`), null while it loads. */
export function useColorCorrection(
  settings: EnvironmentSettings | null,
  reference: ScopedReference | null
): ColorCorrectionLut | null {
  const sampled = settings?.adjustments ? reference : null;
  // Known before any load: a declared class other than Texture3D is the 1D case (`environment.cpp:1074`).
  const isFlat = sampled !== null && !mayName(sampled, DECLARED_TEXTURE_3D);
  const volume = useTexture3DState(isFlat ? null : sampled);
  const flat = useTexture2D(isFlat || volume.isMissing ? sampled : null, 'plain').texture;
  return useMemo(() => {
    if (volume.texture) return { texture: volume.texture, isOneDimensional: false };
    return flat && { texture: flat, isOneDimensional: true };
  }, [volume.texture, flat]);
}
