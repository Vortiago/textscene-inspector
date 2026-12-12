import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { SdfCollisionNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesCollisionSDF3D',
  Component: SdfCollisionNode,
});
