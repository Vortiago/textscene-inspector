import { heldResource } from '../../../../godot/scene/resourceLiteral';
import { GPU_PARTICLES_COLLISION_HEIGHT_FIELD_3D_RESOLUTION_VALUES } from '../../../../godot/scene/particlesCollision3d';
import type { ParsedHeading } from '../../../../parser/utils';
import { enumOr, intOr, realOr } from '../../../../parser/valueParsers';
import { parseBoxVolume } from './parseBoxVolume';
import { parseSdfVolume } from './parseSdfVolume';
import { parseSphereVolume } from './parseSphereVolume';
import type {
  AttractorForce,
  BoxAttractorProperties,
  BoxCollisionProperties,
  CollisionCull,
  FieldTexture,
  HeightFieldProperties,
  SdfCollisionProperties,
  SphereAttractorProperties,
  SphereCollisionProperties,
  VectorFieldAttractorProperties,
} from './types';

/** `gpu_particles_collision_3d.h:39,273`. */
const EVERY_LAYER = 0xffffffff;
/** Only the first 20 bits, which leaves the editor's layers out (`gpu_particles_collision_3d.h:227`). */
const GAME_LAYERS = (1 << 20) - 1;
/** `RESOLUTION_1024` (`gpu_particles_collision_3d.h:229`). */
const DEFAULT_HEIGHT_FIELD_RESOLUTION = 2;

export function parseCollisionCull(properties: Record<string, string>, type: string): CollisionCull {
  return { cullMask: intOr(properties.cull_mask, EVERY_LAYER, `${type} cull_mask`, 'uint32') };
}

/** Each setter assigns bare (`gpu_particles_collision_3d.cpp:859-881`). */
export function parseAttractorForce(properties: Record<string, string>, type: string): AttractorForce {
  return {
    ...parseCollisionCull(properties, type),
    strength: realOr(properties.strength, 1, `${type} strength`),
    attenuation: realOr(properties.attenuation, 1, `${type} attenuation`),
    directionality: realOr(properties.directionality, 0, `${type} directionality`),
  };
}

export function parseFieldTexture(properties: Record<string, string>): FieldTexture {
  return { texture: heldResource(properties.texture) };
}

export function parseHeightField(
  heading: ParsedHeading,
  properties: Record<string, string>
): HeightFieldProperties {
  return {
    ...parseBoxVolume(heading, properties),
    ...parseCollisionCull(properties, heading.type),
    resolution: enumOr(
      properties.resolution,
      DEFAULT_HEIGHT_FIELD_RESOLUTION,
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

type Properties = Record<string, string>;

export const parseSphereAttractor = (
  heading: ParsedHeading,
  properties: Properties
): SphereAttractorProperties => ({
  ...parseSphereVolume(heading, properties),
  ...parseAttractorForce(properties, heading.type),
});

export const parseBoxAttractor = (
  heading: ParsedHeading,
  properties: Properties
): BoxAttractorProperties => ({
  ...parseBoxVolume(heading, properties),
  ...parseAttractorForce(properties, heading.type),
});

export const parseVectorFieldAttractor = (
  heading: ParsedHeading,
  properties: Properties
): VectorFieldAttractorProperties => ({
  ...parseBoxAttractor(heading, properties),
  ...parseFieldTexture(properties),
});

export const parseSphereCollision = (
  heading: ParsedHeading,
  properties: Properties
): SphereCollisionProperties => ({
  ...parseSphereVolume(heading, properties),
  ...parseCollisionCull(properties, heading.type),
});

export const parseBoxCollision = (
  heading: ParsedHeading,
  properties: Properties
): BoxCollisionProperties => ({
  ...parseBoxVolume(heading, properties),
  ...parseCollisionCull(properties, heading.type),
});

export const parseSdfCollision = (
  heading: ParsedHeading,
  properties: Properties
): SdfCollisionProperties => ({
  ...parseSdfVolume(heading, properties),
  ...parseCollisionCull(properties, heading.type),
  ...parseFieldTexture(properties),
});
