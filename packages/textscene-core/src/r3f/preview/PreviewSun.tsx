/**
 * `<PreviewSun>`: Godot's editor preview sun. The root world mounts it only while the scene has no
 * DirectionalLight3D of its own (ADR-0025, `WorldEnvironmentScope.tsx`).
 */

import { useViewQuality } from '../viewShow/ViewShowContext';
import { useMemo } from 'react';
import * as THREE from 'three';
import { LIGHT_3D_DEFAULTS } from '../../godot/scene/light';
import { lightColor, lightIntensity } from '../../nodes/3d/lights/shared/lightStrength';
import { DirectionalShadowMode } from '../../godot/rendering/lights/directionalShadow';
import { directionalShadowUserData } from '../../shaders/shadows/directional/declaration';
import { skyLightUserData } from '../sky/skyLight';
import { directionalShadowDeclaration } from '../../shaders/shadows/directional/godotShadowDeclaration';
import { useProjectSettings, usePhysicalLightUnits } from '../contexts/ProjectSettingsContext';
import { projectRenderingMethod } from '../../parser/projectSettingsParser';
import type { RenderingMethod } from '../../shaders/preprocessor/renderingMethod';
import {
  PREVIEW_SUN_COLOR,
  PREVIEW_SUN_ENERGY,
  PREVIEW_SUN_SHADOW_MAX_DISTANCE,
  previewSunDirection,
  previewSunRotation,
} from './godotPreviewLighting';

/**
 * Where the preview sun stands. It has no scene node, so nothing is anchored to
 * its transform and the distance is free. Only the direction it lights from
 * counts, since the scene's shadow fitter places the shadow box.
 */
const PREVIEW_SUN_DISTANCE = 30;

/**
 * The preview sun's declaration: an authored DirectionalLight3D's, with the editor's max distance
 * (`node_3d_editor_plugin.cpp:9476`), its shadow on (`:10382`) and four splits (`:10383`).
 */
function previewSunShadow(renderingMethod: RenderingMethod, qualityRadius: number, shadows: boolean) {
  return directionalShadowUserData(
    directionalShadowDeclaration(
      {
        shadow_enabled: shadows,
        directional_shadow_mode: DirectionalShadowMode.PARALLEL_4_SPLITS,
        directional_shadow_max_distance: PREVIEW_SUN_SHADOW_MAX_DISTANCE,
      },
      renderingMethod,
      qualityRadius
    )
  );
}

/**
 * Godot's preview sun: a white, energy-1.0 DirectionalLight3D with shadows on.
 * It declares its shadow as an authored `<DirectionalLight3D>` does, and the same fitter fits it.
 * So a scene does not visibly change character the moment it gains its own sun.
 */
export function PreviewSun() {
  const { settings, shadows: shadowSettings } = useProjectSettings();
  const renderingMethod = projectRenderingMethod(settings);
  const qualityRadius = shadowSettings.directionalQuality.radius;
  const { shadows } = useViewQuality();
  const physical = usePhysicalLightUnits();
  const intensity = lightIntensity({ light_energy: PREVIEW_SUN_ENERGY }, 'DirectionalLight3D', physical);
  const color = useMemo(
    () => (physical ? lightColor({ light_color: LIGHT_3D_DEFAULTS.color }, true) : PREVIEW_SUN_COLOR),
    [physical]
  );
  const skyEnergy = physical ? intensity : PREVIEW_SUN_ENERGY;
  const userData = useMemo(
    () => ({
      ...previewSunShadow(renderingMethod, qualityRadius, shadows),
      ...skyLightUserData({ drawsInSky: true, energy: skyEnergy, size: 0 }),
    }),
    [renderingMethod, qualityRadius, skyEnergy, shadows]
  );
  const target = useMemo(() => new THREE.Object3D(), []);
  // A tuple, not a Vector3: R3F assigns an object-valued `position` straight
  // onto the instance, and `Object3D.position` has no setter.
  const position = useMemo((): [number, number, number] => {
    const { x, y, z } = previewSunDirection().multiplyScalar(-PREVIEW_SUN_DISTANCE);
    return [x, y, z];
  }, []);
  // The sun's roll turns its shadow's filter, as Godot fits the splits on the light's basis.
  const rotation = useMemo((): [number, number, number, THREE.EulerOrder] => {
    const { x, y, z, order } = previewSunRotation();
    return [x, y, z, order];
  }, []);

  return (
    <>
      <primitive object={target} />
      <directionalLight
        name="PreviewSun"
        position={position}
        rotation={rotation}
        target={target}
        color={color}
        intensity={intensity}
        castShadow={shadows}
        userData={userData}
      />
    </>
  );
}
