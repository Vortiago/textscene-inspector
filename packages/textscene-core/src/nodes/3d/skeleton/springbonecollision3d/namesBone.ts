import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import type { TscnNode } from '../../../../parser/types.js';
import type { SpringBoneCollision3DProperties } from './types.js';

/** @canonical Whether a node is a SpringBoneCollision3D whose file names a bone, by name or by index */
export function namesBone({ type, properties }: TscnNode): boolean {
  if (!descendsFromClass(type, 'SpringBoneCollision3D')) return false;
  const { boneName, bone } = properties as SpringBoneCollision3DProperties;
  return boneName !== '' || bone >= 0;
}
