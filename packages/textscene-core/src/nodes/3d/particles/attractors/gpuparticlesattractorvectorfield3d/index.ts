import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseVectorFieldAttractor } from './parser';

const gPUParticlesAttractorVectorField3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesAttractorVectorField3D',
  parser: parseVectorFieldAttractor,
};

nodeRegistry.register(gPUParticlesAttractorVectorField3DRegistration);
