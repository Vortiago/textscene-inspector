import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseSpringBoneCollision3D } from '../springbonecollision3d/parser';

const springBoneCollisionPlane3DRegistration: NodeTypeRegistration = {
  typeName: 'SpringBoneCollisionPlane3D',
  parser: parseSpringBoneCollision3D,
};

nodeRegistry.register(springBoneCollisionPlane3DRegistration);
