import { realOr } from '../../../../parser/valueParsers';
import { parseCollisionCull } from './collisionCull';
import type { AttractorForce } from './types';

/** Each setter assigns bare (`gpu_particles_collision_3d.cpp:859-881`). */
export function parseAttractorForce(properties: Record<string, string>, type: string): AttractorForce {
  return {
    ...parseCollisionCull(properties, type),
    strength: realOr(properties.strength, 1, `${type} strength`),
    attenuation: realOr(properties.attenuation, 1, `${type} attenuation`),
    directionality: realOr(properties.directionality, 0, `${type} directionality`),
  };
}
