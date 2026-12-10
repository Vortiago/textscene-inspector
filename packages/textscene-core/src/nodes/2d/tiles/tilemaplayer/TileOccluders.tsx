import { useMemo, useState } from 'react';
import type * as THREE from 'three';
import { useShadowCaster } from '../../../../r3f/lighting2d/shadowCasterRegistry';
import type { OccluderCullMode } from '../../../../r3f/lighting2d/shadowCasterEdges';
import { useDisposeOnRelease } from '../../../../r3f/useDisposeOnRelease';
import { godotPolylineEdges } from '../../../../r3f/gizmo/godotPolylineToSegments';
import { sdfShape } from '../../../../shaders/canvas/sdfShape';
import { vector2Elements } from '../../../../resources/shapes/packedArray';
import { tileLayerOccluders } from '../../../../resources/tileset/tileOccluders';
import type { TileSetModel } from '../../../../resources/tileset/types';
import type { OccluderPolygon2DData } from '../../../../resources/shapes/occluderpolygon2d/types';
import type { PlacedCell } from '../shared/tileData';
import type { TileSetStatus } from '../../../../r3f/useTileSetModel';
import type { TileMapLayerProperties } from './types';

/** The occluders of one occlusion layer that cast alike: one light mask, cull mode and closure. */
interface TileCasterGroup {
  readonly lightMask: number;
  readonly sdfCollision: boolean;
  readonly cullMode: OccluderCullMode;
  readonly isClosed: boolean;
  readonly polygons: OccluderPolygon2DData[];
}

/** The layer's tile occluders, while the layer draws and casts (`tile_map_layer.cpp:224`, `:460`). */
export function LayerOccluders({
  props,
  model,
  status,
}: {
  props: TileMapLayerProperties;
  model: TileSetModel | null;
  status: TileSetStatus;
}) {
  if (!props.enabled || !props.occlusion_enabled || status !== 'loaded' || !model?.occlusionLayers.length)
    return null;
  return props.cells?.length ? <TileOccluders model={model} cells={props.cells} /> : null;
}

/** The tile occluders as shadow casters, from an anchor at the layer origin (`tile_map_layer.cpp:666`). */
function TileOccluders({ model, cells }: { model: TileSetModel; cells: readonly PlacedCell[] }) {
  // A callback ref, so the casters register once the anchor exists.
  const [anchor, setAnchor] = useState<THREE.Group | null>(null);
  const groups = useMemo(() => tileCasterGroups(model, cells), [model, cells]);
  return (
    <>
      {/* paint-order-safe: an empty anchor the shadow pass reads a world transform from. */}
      <group ref={setAnchor} />
      {anchor && groups.map((group, index) => <TileCaster key={index} group={group} anchor={anchor} />)}
    </>
  );
}

function TileCaster({ group, anchor }: { group: TileCasterGroup; anchor: THREE.Object3D }) {
  const sdf = useMemo(
    () =>
      group.sdfCollision
        ? sdfShape(
            group.polygons.map(({ polygon }) => vector2Elements(polygon)),
            group.isClosed
          )
        : null,
    [group]
  );
  useDisposeOnRelease(sdf?.geometry);
  const caster = useMemo(
    () => ({
      edges: groupEdges(group),
      cullMode: group.cullMode,
      occluderLightMask: group.lightMask,
      object: anchor,
      sdf,
    }),
    [group, anchor, sdf]
  );
  useShadowCaster(caster);
  return null;
}

/** The occluders of `cells`, one group for each occlusion layer, cull mode and closure. */
function tileCasterGroups(model: TileSetModel, cells: readonly PlacedCell[]): TileCasterGroup[] {
  const groups = new Map<string, TileCasterGroup>();
  tileLayerOccluders(model, cells).forEach((occluders, layer) => {
    const { lightMask, sdfCollision } = model.occlusionLayers[layer]!;
    for (const occluder of occluders) {
      const key = `${layer}:${occluder.cullMode}:${occluder.isClosed}`;
      let group = groups.get(key);
      if (!group) {
        const { cullMode, isClosed } = occluder;
        groups.set(key, (group = { lightMask, sdfCollision, cullMode, isClosed, polygons: [] }));
      }
      group.polygons.push(occluder);
    }
  });
  return [...groups.values()];
}

/** Every edge of the group's polygons, `[ax,ay, bx,by, …]`. */
function groupEdges({ polygons, isClosed }: TileCasterGroup): Float32Array {
  const parts = polygons.flatMap(({ polygon }) => godotPolylineEdges(polygon, isClosed) ?? []);
  const edges = new Float32Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    edges.set(part, at);
    at += part.length;
  }
  return edges;
}
