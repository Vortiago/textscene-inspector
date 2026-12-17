/** CollisionShape2D registration: the render component. `canvasItem: true`: Node2D-world content. */

import { collisionShape2DSelectsOnClick } from './selectsOnClick';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { CollisionShape2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'CollisionShape2D',
  Component: CollisionShape2D,
  canvasItem: true,
  selectsOnClick: collisionShape2DSelectsOnClick,
});
