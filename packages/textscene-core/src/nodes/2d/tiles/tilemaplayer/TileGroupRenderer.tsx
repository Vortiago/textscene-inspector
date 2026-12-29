/**
 * Draws one row of a y-sorted TileMapLayer, an item of the parent's flat sort. A row is a child
 * canvas item of the layer (`tile_map_layer.cpp:341-357`), so it draws through `<CanvasItem2D>`
 * with the layer's visibility, material, tint and z, at the sequence the sort gave it. The layer's
 * transform sits on the group the rows share (`YSortLayerGroup`), so the row holds the identity.
 */

import { useMemo, type ReactNode } from 'react';
import type { TscnNode } from '../../../../parser/types.js';
import { CanvasItem2D } from '../../../../r3f/components/CanvasItem2D.js';
import { drawableCells } from '../../../../resources/tileset/drawableCell.js';
import type { TileMapLayerProperties } from './types.js';
import { childCanvasItemProperties, withoutNode2DTransform } from '../shared/childCanvasItem.js';
import { useTileSetModel } from '../../../../r3f/useTileSetModel.js';
import { TileQuadrants } from '../../../../r3f/TileQuadrants.js';
import { ySortItemId, type YSortItem } from '../../../../r3f/ySortItems.js';
import type { YSortGroupDescription } from '../../../../r3f/NodeComponentRegistry.js';
import { useNodePath } from '../../../../r3f/contexts/NodePathContext.js';
import { parentPathOf } from '../../../../utils/nodePath.js';
import { useLiveDrawnNode } from '../../../../r3f/liveNodePatches.js';
import { useAnimatedValue } from '../../../../r3f/contexts/AnimatedValueContext.js';
import { LayerOccluders } from './TileOccluders.js';
import { TileCollisionShapes } from './collisionShapes/TileCollisionShapes.js';

export function TileGroupRenderer({ item, node: authored }: { item: YSortItem; node: TscnNode }): ReactNode {
  const path = useNodePath();
  const node = useLiveDrawnNode(authored, path);
  // A row of the sort root paints as a child of the layer. Lifted rows already use the layer path.
  const layerPath = item.tileData?.rootsSort && path ? parentPathOf(path) : path;
  // Idempotent for the rows of a layer that roots its sort, which `asRootRowsNode` already reset.
  const props = withoutNode2DTransform(node.properties as TileMapLayerProperties);
  const { model, status } = useTileSetModel(props.tile_set);
  // The y-sort pass gives the row's drawable cells. An item the pass left whole, because its
  // TileSet had not arrived there, draws every cell of the layer.
  const layerCells = props.cells;
  const cells = useMemo(
    () => item.tileData?.cells ?? (model && layerCells ? drawableCells(model, layerCells) : null),
    [item.tileData?.cells, model, layerCells]
  );
  // The row is one rendering quadrant (`tile_map_layer.cpp:546-548`). Memoised, so the row's
  // batches keep their geometry across a re-render of the sorted list.
  const rowY = item.tileData?.rowOrigin?.ty ?? 0;
  const quadrants = useMemo(
    () => (cells ? [{ canvasItemsPosition: { x: 0, y: rowY }, cells }] : []),
    [cells, rowY]
  );
  // The layer's children are items of the flat sort, so the row holds none. It is named for the
  // row, since every row of the layer draws a group of its own.
  const row = useMemo(
    () => ({ ...node, name: `TileGroup_${node.name}_${ySortItemId(item)}`, children: [] }),
    [node, item]
  );
  const drawable = props.enabled && !!cells?.length && status === 'loaded';

  return (
    <CanvasItem2D
      node={row}
      props={props}
      ownItems={(state) =>
        drawable &&
        model && (
          <TileQuadrants
            quadrants={quadrants}
            layerPath={layerPath ?? node.name}
            model={model}
            selfTint={state.tint.self}
            material={state.material}
            shader={state.shader}
            materialShader={state.materialShader}
            lightMask={state.lightMask}
            zFinal={state.zFinal}
            sampler={state.sampler}
          />
        )
      }
    />
  );
}

/** What a layer whose parent's sort draws its rows holds once, where its own component never mounts. */
export function YSortedLayerParts({ node: authored }: { node: TscnNode }): ReactNode {
  const path = useNodePath();
  const node = useLiveDrawnNode(authored, path);
  const props = node.properties as TileMapLayerProperties;
  const { model, status } = useTileSetModel(props.tile_set);
  const animatedVisible = useAnimatedValue('visible', (value) => value[0] !== 0);
  if (!(animatedVisible ?? props.visible !== false)) return null;
  return (
    <CanvasItem2D
      node={node}
      props={withoutNode2DTransform(props)}
      gizmo={<LayerOccluders props={props} model={model} status={status} />}
    >
      <TileCollisionShapes node={node} model={model} status={status} />
    </CanvasItem2D>
  );
}

/** The layer as its own rows draw it: below the group the layer's component placed. */
export function asRootRowsNode(node: TscnNode): TscnNode {
  return { ...node, properties: childCanvasItemProperties(node.properties as TileMapLayerProperties) };
}

/** What the y-sort pass needs to know about this layer to decompose it per row. */
export function describeYSortLayer(node: TscnNode): YSortGroupDescription {
  const props = node.properties as TileMapLayerProperties;
  return {
    tileSetRef: props.tile_set ?? '',
    ySortOrigin: props.y_sort_origin,
    cells: props.cells ?? null,
  };
}
