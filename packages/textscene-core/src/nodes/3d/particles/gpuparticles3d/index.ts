import { nodeRegistry, type NodeTypeRegistration } from '../../../../core/NodeRegistry';
import { parseGPUParticles3D } from './parser';

const gpuParticles3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticles3D',
  parser: parseGPUParticles3D,
};

nodeRegistry.register(gpuParticles3DRegistration);
