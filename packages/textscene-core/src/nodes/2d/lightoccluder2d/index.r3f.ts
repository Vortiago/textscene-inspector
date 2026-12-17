import { lightOccluder2DSelectsOnClick } from './selectsOnClick';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { LightOccluder2D } from './Component';

nodeComponentRegistry.register({
  typeName: 'LightOccluder2D',
  Component: LightOccluder2D,
  canvasItem: true,
  selectsOnClick: lightOccluder2DSelectsOnClick,
});
