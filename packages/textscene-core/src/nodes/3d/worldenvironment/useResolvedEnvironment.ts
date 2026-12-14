/**
 * Resolves `WorldEnvironment.environment` or `Camera3D.environment` → `Environment.sky` →
 * `Sky.sky_material`, in the `SubResource` or the `ExtResource` form at every level, as Godot does,
 * and the Environment's Texture2D slots. A lost sky also loses the ambient an Environment draws
 * from it, so surfaces the sun does not reach go black.
 */

import { useViewQuality } from '../../../r3f/viewShow/ViewShowContext';
import { usePhysicalLightUnits } from '../../../r3f/contexts/ProjectSettingsContext';
import { useMemo } from 'react';
import { createEnvironmentSettings } from '../../../resources/environment/build';
import { ENVIRONMENT } from '../../../resources/environment/kind';
import { useNodeReference, useReferencedResource, type ScopedReference } from '../../../resources/reading';
import { useSceneResources } from '../../../r3f/SceneResourcesContext';
import { SKY } from '../../../resources/sky/kind';
import { useProjectClearColorSrgb } from '../../../r3f/useProjectClearColor';
import type { EnvironmentResolution } from '../../../r3f/environment/WorldEnvironmentScope';
import { NO_RESOLUTION, PENDING_RESOLUTION } from '../../../r3f/environment/worldGroup';
import { useColorCorrection, useGlowMap } from './environmentTextures';
import { useNodePath } from '../../../r3f/contexts/NodePathContext';

/**
 * The resolution is `pending` only while the Environment itself loads. The inline case resolves on
 * the first render, so an all-inline scene resolves in one pass. The sky applies once it resolves
 * (**Progressive fill-in**), and each level's references resolve in the file that holds them.
 */
export function useResolvedEnvironment(environmentRef: string | undefined): EnvironmentResolution {
  return useEnvironmentOf(useNodeReference(environmentRef, useSceneResources()));
}

/** The Environment `reference` names, from any holder: a node's property or a project setting. */
export function useEnvironmentOf(reference: ScopedReference | null): EnvironmentResolution {
  const read = useReferencedResource(reference, ENVIRONMENT);
  const environment = read.value;
  const skyRead = useReferencedResource(environment?.sky ?? null, SKY);
  const sky = skyRead.value ?? null;

  const physical = usePhysicalLightUnits();
  const clearColor = useProjectClearColorSrgb();
  // Apart from the sky, so a sky `.tres` that loads later keeps `settings`, and with it the
  // compositor's effect.
  const properties = environment?.properties;
  const settings = useMemo(
    () => (properties ? createEnvironmentSettings(properties, clearColor, physical) : null),
    [properties, clearColor, physical]
  );

  const glowMap = useGlowMap(useViewQuality().glow ? settings : null, environment?.glowMap ?? null);
  const colorCorrection = useColorCorrection(settings, environment?.colorCorrection ?? null);
  const holderPath = useNodePath();

  return useMemo((): EnvironmentResolution => {
    if (read.status === 'pending') return PENDING_RESOLUTION;
    if (!settings) return NO_RESOLUTION;
    return { status: 'resolved', environment: { settings, sky, glowMap, colorCorrection, holderPath } };
  }, [read.status, settings, sky, glowMap, colorCorrection, holderPath]);
}
