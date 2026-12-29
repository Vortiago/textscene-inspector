import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { CollisionPolygon2D } from './Component';
import { collisionPolygon2DEditRect } from './editRect';
import { collisionPolygon2DSelectsOnClick } from './selectsOnClick';

nodeComponentRegistry.register({
  typeName: 'CollisionPolygon2D',
  Component: CollisionPolygon2D,
  canvasItem: true,
  editRect: collisionPolygon2DEditRect,
  selectsOnClick: collisionPolygon2DSelectsOnClick,
});
