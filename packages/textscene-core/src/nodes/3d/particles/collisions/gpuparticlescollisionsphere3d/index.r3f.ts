import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { SphereCollisionNode } from '../../volume/volumeNode';

nodeComponentRegistry.register({
  typeName: 'GPUParticlesCollisionSphere3D',
  Component: SphereCollisionNode,
});
