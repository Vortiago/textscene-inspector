import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { CollisionPolygon3D } from './Component';

nodeComponentRegistry.register({ typeName: 'CollisionPolygon3D', Component: CollisionPolygon3D });
