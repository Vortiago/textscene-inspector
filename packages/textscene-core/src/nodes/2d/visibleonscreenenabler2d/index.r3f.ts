import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { VisibleOnScreenNotifier2D } from '../visibleonscreennotifier2d/Component';

nodeComponentRegistry.register({
  typeName: 'VisibleOnScreenEnabler2D',
  Component: VisibleOnScreenNotifier2D,
  canvasItem: true,
});
