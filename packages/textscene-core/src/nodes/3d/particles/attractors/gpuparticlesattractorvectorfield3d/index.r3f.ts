import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { VectorFieldAttractorNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesAttractorVectorField3D',
  Component: VectorFieldAttractorNode,
});
