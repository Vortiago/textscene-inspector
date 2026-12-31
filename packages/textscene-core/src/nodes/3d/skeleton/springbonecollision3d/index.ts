import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseSpringBoneCollision3D } from './parser';

const springBoneCollision3DRegistration: NodeTypeRegistration = {
  typeName: 'SpringBoneCollision3D',
  parser: parseSpringBoneCollision3D,
};

nodeRegistry.register(springBoneCollision3DRegistration);
