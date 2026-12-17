import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { Line2D } from './Component';
import { line2DSelectsOnClick } from './selectsOnClick';

nodeComponentRegistry.register({
  typeName: 'Line2D',
  Component: Line2D,
  canvasItem: true,
  selectsOnClick: line2DSelectsOnClick,
});

export * from './Component';
