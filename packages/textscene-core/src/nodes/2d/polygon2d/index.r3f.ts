import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { Polygon2D } from './Component';
import { polygon2DSelectsOnClick } from './selectsOnClick';

nodeComponentRegistry.register({
  typeName: 'Polygon2D',
  Component: Polygon2D,
  canvasItem: true,
  selectsOnClick: polygon2DSelectsOnClick,
});
