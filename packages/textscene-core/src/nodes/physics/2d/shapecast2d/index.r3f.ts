import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { ShapeCast2D } from './Component';

nodeComponentRegistry.register({ typeName: 'ShapeCast2D', Component: ShapeCast2D, canvasItem: true });
