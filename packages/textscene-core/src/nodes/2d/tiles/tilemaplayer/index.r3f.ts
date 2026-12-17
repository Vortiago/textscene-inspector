import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { TileMapLayer } from './Component';
import { tileMapLayerSelectsOnClick } from './selectsOnClick';
import {
  TileGroupRenderer,
  YSortedLayerOccluders,
  asRootRowsNode,
  describeYSortLayer,
} from './TileGroupRenderer';

nodeComponentRegistry.register({
  typeName: 'TileMapLayer',
  Component: TileMapLayer,
  canvasItem: true,
  selectsOnClick: tileMapLayerSelectsOnClick,
  // A y_sort_enabled layer is drawn per row by the y-sort pass rather than whole.
  ySortGroup: {
    describe: describeYSortLayer,
    asRootRows: asRootRowsNode,
    Renderer: TileGroupRenderer,
    LayerParts: YSortedLayerOccluders,
  },
});
