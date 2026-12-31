import { nodeRegistry } from '../../../core/NodeRegistry';
import { parseVisibleOnScreenNotifier2D } from '../visibleonscreennotifier2d/parser';

nodeRegistry.register({
  typeName: 'VisibleOnScreenEnabler2D',
  parser: parseVisibleOnScreenNotifier2D,
});
