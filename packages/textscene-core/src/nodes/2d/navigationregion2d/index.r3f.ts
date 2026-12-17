import { navigationRegion2DSelectsOnClick } from './selectsOnClick';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { NavigationRegion2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'NavigationRegion2D',
  Component: NavigationRegion2D,
  canvasItem: true,
  selectsOnClick: navigationRegion2DSelectsOnClick,
});
