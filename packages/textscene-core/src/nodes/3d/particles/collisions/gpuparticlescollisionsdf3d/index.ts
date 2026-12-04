import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseSdfCollision } from './parser';

const gPUParticlesCollisionSDF3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesCollisionSDF3D',
  parser: parseSdfCollision,
};

nodeRegistry.register(gPUParticlesCollisionSDF3DRegistration);
