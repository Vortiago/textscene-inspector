import { nodeRegistry } from '../../../core/NodeRegistry';
import { parseVisibleOnScreenNotifier2D } from './parser';

nodeRegistry.register({
  typeName: 'VisibleOnScreenNotifier2D',
  parser: parseVisibleOnScreenNotifier2D,
});

export * from './parser';
export * from './types';
