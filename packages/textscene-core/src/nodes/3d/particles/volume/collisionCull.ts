import { intOr } from '../../../../parser/valueParsers';
import type { CollisionCull } from './types';
import { GPU_PARTICLES_COLLISION_3D_DEFAULT_CULL_MASK } from '../../../../godot/scene/particlesCollision3d.js';

export function parseCollisionCull(properties: Record<string, string>, type: string): CollisionCull {
  return {
    cullMask: intOr(
      properties.cull_mask,
      GPU_PARTICLES_COLLISION_3D_DEFAULT_CULL_MASK,
      `${type} cull_mask`,
      'uint32'
    ),
  };
}
