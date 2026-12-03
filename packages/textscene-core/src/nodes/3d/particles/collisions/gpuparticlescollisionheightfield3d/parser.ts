import { GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_VALUES } from '../../../../../godot/scene/particlesCollision3d';
import type { ParsedHeading } from '../../../../../parser/utils';
import { enumOr, intOr } from '../../../../../parser/valueParsers';
import { parseCollisionCull } from '../../volume/collisionCull';
import { parseBoxVolume } from '../../volume/parseBoxVolume';
import type { HeightFieldProperties } from '../../volume/types';

/** Only the first 20 bits, which leaves the editor's layers out (`gpu_particles_collision_3d.h:227`). */
const GAME_LAYERS = (1 << 20) - 1;
/** `RESOLUTION_1024` (`gpu_particles_collision_3d.h:229`). */
const DEFAULT_RESOLUTION = 2;

export function parseHeightField(
  heading: ParsedHeading,
  properties: Record<string, string>
): HeightFieldProperties {
  return {
    ...parseBoxVolume(heading, properties),
    ...parseCollisionCull(properties, heading.type),
    resolution: enumOr(
      properties.resolution,
      DEFAULT_RESOLUTION,
      GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_VALUES,
      `${heading.type} resolution`
    ),
    heightfieldMask: intOr(
      properties.heightfield_mask,
      GAME_LAYERS,
      `${heading.type} heightfield_mask`,
      'uint32'
    ),
  };
}
