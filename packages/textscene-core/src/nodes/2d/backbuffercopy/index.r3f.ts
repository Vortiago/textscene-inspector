/** BackBufferCopy registration: the component, which draws nothing and copies the back buffer. */

import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { backBufferCopyEditRect } from './editRect';
import { BackBufferCopy } from './Component';

nodeComponentRegistry.register({
  typeName: 'BackBufferCopy',
  Component: BackBufferCopy,
  canvasItem: true,
  renderIntent: 'transform-only',
  editRect: backBufferCopyEditRect,
});
