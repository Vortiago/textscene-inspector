import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseSphereCollision } from './parser';

const gPUParticlesCollisionSphere3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesCollisionSphere3D',
  parser: parseSphereCollision,
};

nodeRegistry.register(gPUParticlesCollisionSphere3DRegistration);
