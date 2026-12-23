import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { PhysicalBone3D } from './Component';

nodeComponentRegistry.register({
  typeName: 'PhysicalBone3D',
  Component: PhysicalBone3D,
  scenePass: true,
});
