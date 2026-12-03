import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseBoxCollision } from './parser';

const gPUParticlesCollisionBox3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesCollisionBox3D',
  parser: parseBoxCollision,
};

nodeRegistry.register(gPUParticlesCollisionBox3DRegistration);
