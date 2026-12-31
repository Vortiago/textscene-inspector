import type * as THREE from 'three';
import { isDirectionalLight } from '../../../shaders/shadows/directional/lightLists';
import { directionalLighting } from '../../../nodes/3d/lights/directionallight3d/directionalLighting';
import { parseDirectionalSky } from '../../../nodes/3d/lights/directionallight3d/parser';
import { parseLightStrength } from '../../../nodes/3d/lights/shared/parser';
import { parseColor } from '../../../utils/colorParser';
import { lightColorFromTemperature, LIGHT_3D_DEFAULTS } from '../../../godot/scene/light';
import { godotColorToLinear } from '../../../r3f/godotColor';
import { isPointLight, isSpotLight, isLight } from '../../../shaders/shadows/isLight';
import { godotEnergyOfIntensity, lightIntensity } from '../../../nodes/3d/lights/shared/lightStrength';

/** Godot imports a glTF light's intensity as its `light_energy` (`gltf_light.cpp:162-171`). */
export function importLightEnergies(root: THREE.Object3D): void {
  root.traverse((object) => {
    if (isLight(object))
      object.intensity = lightIntensity({ light_energy: object.intensity, light_negative: false });
  });
}

// The clone may already be mounted when project.godot loads.
export function applyPhysicalLightUnits(
  overrides: ReadonlyMap<THREE.Light, Readonly<Record<string, string>>>
): () => void {
  const restore: (() => void)[] = [];
  for (const [object, raw] of overrides) {
    const type = isDirectionalLight(object)
      ? 'DirectionalLight3D'
      : isPointLight(object)
        ? 'OmniLight3D'
        : isSpotLight(object)
          ? 'SpotLight3D'
          : null;
    if (!type) continue;
    const { intensity } = object;
    const authored: Record<string, unknown> = {};
    const color = object.color.clone();
    const properties = parseLightStrength(raw, godotEnergyOfIntensity(intensity));
    if (raw.light_color) object.color.copy(godotColorToLinear(parseColor(properties.light_color)));
    const tint = lightColorFromTemperature(properties.light_temperature ?? LIGHT_3D_DEFAULTS.temperature);
    object.color.multiply(godotColorToLinear(tint));
    if (type === 'DirectionalLight3D') {
      const lighting = directionalLighting({ ...properties, ...parseDirectionalSky(raw) }, true);
      object.intensity = lighting.intensity;
      for (const key of Object.keys(lighting.userData)) authored[key] = object.userData[key];
      Object.assign(object.userData, lighting.userData);
    } else {
      object.intensity = lightIntensity(properties, type, true);
    }
    restore.push(() => {
      object.color.copy(color);
      object.intensity = intensity;
      Object.assign(object.userData, authored);
    });
  }
  return () => restore.forEach((reset) => reset());
}
