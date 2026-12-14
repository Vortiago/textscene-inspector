import { isIntensityProperty } from '../../../../godot/scene/light.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';

export function lastIntensityName(raw: Readonly<Record<string, string>>): string | undefined {
  if (raw.light_intensity_lux === undefined)
    return raw.light_intensity_lumens === undefined ? undefined : 'light_intensity_lumens';
  if (raw.light_intensity_lumens === undefined) return 'light_intensity_lux';
  let intensity: string | undefined;
  for (const [name] of propertyWrites(raw)) {
    if (isIntensityProperty(name)) intensity = name;
  }
  return intensity;
}
