import {
  GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_DEFAULT_RESOLUTION,
  GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_VALUES,
} from '../../../../../godot/scene/particlesCollision3d';
import { GODOT_EDITOR_LAYERS_MASK } from '../../../../../godot/scene/visualLayers';
import type { ParsedHeading } from '../../../../../parser/utils';
import { enumOr, intOr } from '../../../../../parser/valueParsers';
import { parseCollisionCull } from '../../volume/collisionCull';
import { parseBoxVolume } from '../../volume/parseBoxVolume';
import type { HeightFieldProperties } from '../../volume/types';

export function parseHeightField(
  heading: ParsedHeading,
  properties: Record<string, string>
): HeightFieldProperties {
  return {
    ...parseBoxVolume(heading, properties),
    ...parseCollisionCull(properties, heading.type),
    resolution: enumOr(
      properties.resolution,
      GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_DEFAULT_RESOLUTION,
      GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_VALUES,
      `${heading.type} resolution`
    ),
    heightfieldMask: intOr(
      properties.heightfield_mask,
      GODOT_EDITOR_LAYERS_MASK,
      `${heading.type} heightfield_mask`,
      'uint32'
    ),
  };
}
