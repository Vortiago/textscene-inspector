import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { CollisionPolygon2D } from './Component';
import { collisionPolygon2DSelectsOnClick } from './selectsOnClick';

nodeComponentRegistry.register({
  typeName: 'CollisionPolygon2D',
  Component: CollisionPolygon2D,
  canvasItem: true,
  selectsOnClick: collisionPolygon2DSelectsOnClick,
});
