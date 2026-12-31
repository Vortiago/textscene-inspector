import type { ParsedHeading } from '../../../parser/utils';
import { ShadowmaskMode } from '../../../godot/scene/lightmapGi';
import { enumOr } from '../../../parser/valueParsers';
import { parseVisualInstance3D } from '../visualinstance3d/parser';
import type { LightmapGIProperties } from './types';

const SHADOWMASK_MODES = Object.values(ShadowmaskMode);

export function parseLightmapGI(
  heading: ParsedHeading,
  properties: Record<string, string>
): LightmapGIProperties {
  return {
    ...parseVisualInstance3D(heading, properties),
    lightData: properties.light_data,
    shadowmaskMode: enumOr(
      properties.shadowmask_mode,
      ShadowmaskMode.NONE,
      SHADOWMASK_MODES,
      'LightmapGI.shadowmask_mode'
    ),
  };
}
