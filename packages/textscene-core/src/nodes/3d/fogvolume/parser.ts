import {
  FOG_VOLUME_DEFAULT_SHAPE,
  FOG_VOLUME_DEFAULT_SIZE,
  fogVolumeSize,
} from '../../../godot/rendering/environment/fogVolume';
import type { ParsedHeading } from '../../../parser/utils';
import { intOr, vec3Or } from '../../../parser/valueParsers';
import { parseVisualInstance3D } from '../visualinstance3d/parser';
import type { FogVolumeProperties } from './types';

export function parseFogVolume(
  heading: ParsedHeading,
  properties: Record<string, string>
): FogVolumeProperties {
  return {
    ...parseVisualInstance3D(heading, properties),
    size: fogVolumeSize(vec3Or(properties.size, FOG_VOLUME_DEFAULT_SIZE, 'FogVolume size')),
    shape: intOr(properties.shape, FOG_VOLUME_DEFAULT_SHAPE, 'FogVolume shape'),
    material: properties.material,
  };
}
