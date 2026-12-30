import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { BackBufferCopy } from './Component';

nodeComponentRegistry.register({
  typeName: 'BackBufferCopy',
  Component: BackBufferCopy,
  canvasItem: true,
  renderIntent: 'transform-only',
});
