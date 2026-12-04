import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { SphereAttractorNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesAttractorSphere3D',
  Component: SphereAttractorNode,
});
