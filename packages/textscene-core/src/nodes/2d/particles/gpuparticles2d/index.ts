import { nodeRegistry } from '../../../../core/NodeRegistry';
import { parseGPUParticles2D } from './parser';

nodeRegistry.register({ typeName: 'GPUParticles2D', parser: parseGPUParticles2D });
