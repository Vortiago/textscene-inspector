import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseSphereAttractor } from './parser';

const gPUParticlesAttractorSphere3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesAttractorSphere3D',
  parser: parseSphereAttractor,
};

nodeRegistry.register(gPUParticlesAttractorSphere3DRegistration);
