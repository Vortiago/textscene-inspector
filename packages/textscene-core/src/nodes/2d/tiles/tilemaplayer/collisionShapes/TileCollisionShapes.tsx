import { useMemo } from 'react';
import { SERVER_ITEM_VISIBILITY_LAYER } from '../../../../../godot/rendering/canvasCull';
import { snappedItemPoint } from '../../../../../godot/rendering/pixelSnap';
import { CANVAS_ITEM_Z_MAX } from '../../../../../godot/rendering/rendering';
import { TileMapVisibilityMode } from '../../../../../godot/scene/tileMap';
import type { TscnNode } from '../../../../../parser/types';
import { CanvasMeshBody } from '../../../../../r3f/canvasMesh/CanvasMeshBody';
import {
  useCanvasMeshTexture,
  type CanvasMeshTextureSlot,
} from '../../../../../r3f/canvasMesh/useCanvasMeshTexture';
import {
  extraFrame,
  PaintFrameProvider,
  useNodePaint,
  type PaintFrame,
} from '../../../../../r3f/canvasItemPass/nodePaint';
import type { ExtraSortItem } from '../../../../../r3f/canvasItemPass/ySort';
import { ysortsChildren } from '../../../../../r3f/canvasPaintOrder';
import { NodePathProvider, useNodePath } from '../../../../../r3f/contexts/NodePathContext';
import { useSnaps2DTransformsToPixel } from '../../../../../r3f/contexts/PixelSnapContext';
import { useOwnSortRuns } from '../../../../../r3f/contexts/YSortContext';
import { useDisposeOnRelease } from '../../../../../r3f/useDisposeOnRelease';
import type { TileSetStatus } from '../../../../../r3f/useTileSetModel';
import { useViewShow } from '../../../../../r3f/viewShow/ViewShowContext';
import { memoisedImport } from '../../../../../resources/memoisedImport';
import type { TileSetModel } from '../../../../../resources/tileset/types';
import { useLazyModule } from '../../../../../resources/useLazyModule';
import { parseNode2D } from '../../../../base/node2d/parser';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../../../physics/shared/debugColor';
import type { PlacedCell } from '../../shared/tileData';
import type { TileMapLayerProperties } from '../types';
import type { CollisionDrawing } from './collisionDrawings';

// Lazy: the polygon union and the convex partition stay off the first paint until a layer shows its shapes.
const loadCollisionDrawings = memoisedImport(() => import('./collisionDrawings'));

interface TileCollisionShapesProps {
  /** The layer. */
  node: TscnNode;
  model: TileSetModel | null;
  status: TileSetStatus;
}

/** The physics shapes of the layer's tiles, as child canvas items of the item the caller sits in. */
export function TileCollisionShapes({ node, model, status }: TileCollisionShapesProps) {
  const props = node.properties as TileMapLayerProperties;
  const { collisions } = useViewShow();
  const isShown = props.enabled && props.collision_enabled && showsShapes(props, collisions);
  if (!isShown || status !== 'loaded' || !model?.physicsLayerCount || !props.cells?.length) return null;
  return (
    <LayerShapes
      node={node}
      model={model}
      cells={props.cells}
      physicsQuadrantSize={props.physics_quadrant_size}
    />
  );
}

// tile_map_layer.cpp:1090
function showsShapes(
  { collision_visibility_mode: mode }: TileMapLayerProperties,
  collisions: boolean
): boolean {
  if (mode === TileMapVisibilityMode.DEFAULT) return collisions;
  return mode === TileMapVisibilityMode.FORCE_SHOW;
}

interface LayerShapesProps {
  node: TscnNode;
  model: TileSetModel;
  cells: readonly PlacedCell[];
  physicsQuadrantSize: number;
}

function LayerShapes({ node, model, cells, physicsQuadrantSize }: LayerShapesProps) {
  const lazy = useLazyModule(loadCollisionDrawings);
  const shapes = useMemo(
    () =>
      lazy?.collisionDrawings(
        { name: node.name, model, cells, physicsQuadrantSize },
        DEFAULT_COLLISION_DEBUG_COLOR
      ) ?? null,
    [lazy, node.name, model, cells, physicsQuadrantSize]
  );
  useDisposeOnRelease(shapes);
  const frames = useDrawingFrames(node, shapes?.drawings ?? NO_DRAWINGS);
  return (
    // The items have no node, so no animated value of the layer drives them a second time.
    <NodePathProvider path={null}>
      {shapes?.drawings.map((drawing, index) => (
        <PaintFrameProvider key={index} value={frames[index]!}>
          <ShapesItem name={`${node.name}_collision_shapes`} drawing={drawing} />
        </PaintFrameProvider>
      ))}
    </NodePathProvider>
  );
}

const NO_DRAWINGS: readonly CollisionDrawing[] = [];

/** Where each drawing paints: after the layer's children, or where the y-sort of the layer puts it. */
// renderer_canvas_cull.cpp:110
function useDrawingFrames(node: TscnNode, drawings: readonly CollisionDrawing[]): PaintFrame[] {
  const path = useNodePath();
  const { tail } = useNodePaint(node, path);
  const isSorted = path !== null && ysortsChildren(node);
  const snapsToPixel = useSnaps2DTransformsToPixel();
  const pieces = useMemo(
    () =>
      drawings.map(({ position }, index): ExtraSortItem => ({
        id: `${path}#collision_shapes_${index}`,
        origin: snapsToPixel ? snappedItemPoint(position) : position,
        size: 1,
        followsChildren: true,
      })),
    [drawings, path, snapsToPixel]
  );
  const runs = useOwnSortRuns(isSorted ? path : null, pieces);
  return useMemo(() => pieces.map((_piece, index) => extraFrame(runs[index] ?? tail)), [pieces, runs, tail]);
}

const NO_TEXTURE: CanvasMeshTextureSlot = { reference: null };

function ShapesItem({ name, drawing: { position, surfaces } }: { name: string; drawing: CollisionDrawing }) {
  const item = useMemo((): TscnNode => shapesNode(name, position), [name, position]);
  const props = item.properties as ReturnType<typeof parseNode2D>;
  const texture = useCanvasMeshTexture(props, NO_TEXTURE);
  return (
    <CanvasMeshBody node={item} props={props} texture={texture} withoutTexture="white" surfaces={surfaces} />
  );
}

/** A canvas item at the server's defaults: it takes neither the layer's material nor its light mask. */
// tile_map_layer.cpp:167
function shapesNode(name: string, position: CollisionDrawing['position']): TscnNode {
  const properties = parseNode2D({ type: 'Node2D', attributes: { name } }, {});
  return {
    name,
    type: 'Node2D',
    properties: {
      ...properties,
      position,
      z_index: CANVAS_ITEM_Z_MAX - 1,
      visibility_layer: SERVER_ITEM_VISIBILITY_LAYER,
    },
    rawProperties: {},
    children: [],
  };
}
