import { nodeRegistry } from '../../../../core/NodeRegistry';
import { parseCast2D } from '../shared/parseCast2D';

nodeRegistry.register({ typeName: 'RayCast2D', parser: parseCast2D });
