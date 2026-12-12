import { nodeRegistry, type NodeTypeRegistration } from '../../../../../core/NodeRegistry';
import { parseBoxAttractor } from './parser';

const gPUParticlesAttractorBox3DRegistration: NodeTypeRegistration = {
  typeName: 'GPUParticlesAttractorBox3D',
  parser: parseBoxAttractor,
};

nodeRegistry.register(gPUParticlesAttractorBox3DRegistration);
