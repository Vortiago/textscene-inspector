import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { VisibleOnScreenNotifier2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'VisibleOnScreenNotifier2D',
  Component: VisibleOnScreenNotifier2D,
  canvasItem: true,
});
