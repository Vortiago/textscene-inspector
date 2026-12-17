import { path2DSelectsOnClick } from './selectsOnClick';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { Path2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'Path2D',
  Component: Path2D,
  canvasItem: true,
  selectsOnClick: path2DSelectsOnClick,
});
