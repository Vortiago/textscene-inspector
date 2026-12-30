import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { Skeleton3D } from './Component';

nodeComponentRegistry.register({
  typeName: 'Skeleton3D',
  Component: Skeleton3D,
  scenePass: true,
});
