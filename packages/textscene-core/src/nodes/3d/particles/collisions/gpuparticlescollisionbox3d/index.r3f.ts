import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { BoxCollisionNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesCollisionBox3D',
  Component: BoxCollisionNode,
});
