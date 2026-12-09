/**
 * The Texture2D slots an Environment holds, each a reference the decode handed on. The reference
 * carries whether every holder from the node's property down to it is local to scene, which
 * decides whether Godot sets a ViewportTexture up (`packed_scene.cpp:701-704`,
 * `core/io/resource.cpp:497-503`).
 */

import { useMemo } from 'react';
import type * as THREE from 'three';
import { useTexture2D } from '../../../resources/useTexture2D';
import { useTexture3DState } from '../../../resources/useTexture3D';
import type { ColorCorrectionLut } from '../../../r3f/environment/passToneMap';
import { glowParamsFor, samplesGlowMap } from '../../../resources/environment/godotGlow';
import type { EnvironmentSettings } from '../../../resources/environment/types';
import type { ScopedReference } from '../../../resources/reading';
import {
  findExtResource,
  findSubResource,
  parseResourceReference,
} from '../../../resources/SubResourceResolver';
import { descendsFromClass } from '../../../godot/classdb/classBaseTypes';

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
  return useTexture2D(isSampled ? glowMap : null, 'plain').texture;
}

/** The `adjustment_color_correction` texture (`renderer_scene_render_rd.cpp:751`), null while it loads. */
export function useColorCorrection(
  settings: EnvironmentSettings | null,
  reference: ScopedReference | null
): ColorCorrectionLut | null {
  const sampled = settings?.adjustments ? reference : null;
  const declared = sampled && declaredClassOf(sampled);
  const isFlat = declared !== null && descendsFromClass(declared, 'Texture2D');
  const volume = useTexture3DState(isFlat ? null : sampled);
  const flat = useTexture2D(isFlat || (!declared && volume.isMissing) ? sampled : null, 'plain').texture;
  return useMemo(() => {
    if (volume.texture) return { texture: volume.texture, isOneDimensional: false };
    return flat && { texture: flat, isOneDimensional: true };
  }, [volume.texture, flat]);
}

/** The class the reference's own table declares: null for a path, and for an id the table lacks. */
function declaredClassOf({ ref, resources }: ScopedReference): string | null {
  const parsed = ref ? parseResourceReference(ref) : null;
  if (!parsed) return null;
  const entry =
    parsed.type === 'ExtResource'
      ? findExtResource(resources.externalResources, parsed.id)
      : findSubResource(resources.internalResources, parsed.id);
  return entry?.type ?? null;
}
