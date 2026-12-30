import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { RayCast2D } from './Component';

nodeComponentRegistry.register({ typeName: 'RayCast2D', Component: RayCast2D, canvasItem: true });
