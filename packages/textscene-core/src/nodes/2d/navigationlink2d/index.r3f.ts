/**
 * NavigationLink2D draws nothing of its own (ADR-0008). It reuses the Node2D
 * component, so its children still land in the right transform space.
 */

import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { Node2D } from '../../base/node2d/Component';
import { navigationLink2DSelectsOnClick } from './selectsOnClick';

nodeComponentRegistry.register({
  typeName: 'NavigationLink2D',
  Component: Node2D,
  canvasItem: true,
  renderIntent: 'transform-only',
  selectsOnClick: navigationLink2DSelectsOnClick,
});
