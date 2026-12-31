import { nodeRegistry } from '../../../../core/NodeRegistry';
import { parseCollisionPolygon3D } from './parser';

nodeRegistry.register({ typeName: 'CollisionPolygon3D', parser: parseCollisionPolygon3D });
