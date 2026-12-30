import { nodeRegistry } from '../../../../core/NodeRegistry';
import { parseCollisionPolygon2D } from './parser';

nodeRegistry.register({ typeName: 'CollisionPolygon2D', parser: parseCollisionPolygon2D });
