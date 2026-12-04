import { intOr } from '../../../../parser/valueParsers';
import type { CollisionCull } from './types';

/** `gpu_particles_collision_3d.h:39,273`. */
const EVERY_LAYER = 0xffffffff;

export function parseCollisionCull(properties: Record<string, string>, type: string): CollisionCull {
  return { cullMask: intOr(properties.cull_mask, EVERY_LAYER, `${type} cull_mask`, 'uint32') };
}
