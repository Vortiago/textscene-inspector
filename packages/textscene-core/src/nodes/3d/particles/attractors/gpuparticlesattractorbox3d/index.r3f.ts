import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { BoxAttractorNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesAttractorBox3D',
  Component: BoxAttractorNode,
});
