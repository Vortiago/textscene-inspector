import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseSpringBoneCollisionSphere3D } from './parser';

const springBoneCollisionSphere3DRegistration: NodeTypeRegistration = {
  typeName: 'SpringBoneCollisionSphere3D',
  parser: parseSpringBoneCollisionSphere3D,
};

nodeRegistry.register(springBoneCollisionSphere3DRegistration);
