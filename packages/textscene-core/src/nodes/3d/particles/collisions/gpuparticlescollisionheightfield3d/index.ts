import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseHeightField } from './parser';

const gPUParticlesCollisionHeightField3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesCollisionHeightField3D',
  parser: parseHeightField,
};

nodeRegistry.register(gPUParticlesCollisionHeightField3DRegistration);
