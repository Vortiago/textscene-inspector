import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { Sprite2D } from './Component';
import { sprite2DSelectsOnClick } from './selectsOnClick';

nodeComponentRegistry.register({
  typeName: 'Sprite2D',
  Component: Sprite2D,
  canvasItem: true,
  selectsOnClick: sprite2DSelectsOnClick,
});
