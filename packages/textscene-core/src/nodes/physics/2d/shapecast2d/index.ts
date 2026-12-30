import { nodeRegistry } from '../../../../core/NodeRegistry';
import { parseShapeCast2D } from './parser';

nodeRegistry.register({ typeName: 'ShapeCast2D', parser: parseShapeCast2D });
