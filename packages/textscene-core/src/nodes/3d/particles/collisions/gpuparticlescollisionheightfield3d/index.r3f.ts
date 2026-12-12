import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { HeightFieldCollisionNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesCollisionHeightField3D',
  Component: HeightFieldCollisionNode,
});
