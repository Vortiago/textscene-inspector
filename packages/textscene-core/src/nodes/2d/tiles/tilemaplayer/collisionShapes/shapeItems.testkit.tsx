import type { ReactNode } from 'react';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../../../parser/TscnParser';
import type { TscnScene, TscnNode } from '../../../../../parser/types';
import { CanvasWorkspaceProvider } from '../../../../../r3f/contexts/CanvasWorkspaceContext';
import { SelectionProvider } from '../../../../../r3f/contexts/SelectionContext';
import { SceneResourcesProvider } from '../../../../../r3f/SceneResourcesContext';
import { settleLoads } from '../../../../../r3f/testing/settleLoads';
import { ViewShowProvider } from '../../../../../r3f/viewShow/ViewShowContext';
import { ResourceLoaderProvider } from '../../../../../resources/ResourceLoaderContext';
import { loaderServing } from '../../../../../resources/testing/servingResourceLoader';
import '../index';
import '../index.r3f';

/** Cells (0, 0) and (1, 0) of a 16 px tile whose collision polygon is the whole cell. */
const CELLS = 'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)';

export interface LayerOptions {
  /** Lines of the root node, the parent of the layer. */
  root?: string;
  /** Lines of the layer. */
  layer?: string;
}

/** A scene with one TileMapLayer, `Layer`, at (100, 50) in a Node2D. */
export function layerScene({ root = '', layer = '' }: LayerOptions = {}): TscnScene {
  return new TscnParser().parse(`[gd_scene format=3]

[sub_resource type="TileSetAtlasSource" id="atlas"]
0:0/0 = 0
0:0/0/physics_layer_0/polygon_0/points = PackedVector2Array(-8, -8, 8, -8, 8, 8, -8, 8)

[sub_resource type="TileSet" id="ts"]
physics_layer_0/collision_layer = 1
sources/0 = SubResource("atlas")

[node name="Root" type="Node2D"]
${root}

[node name="Layer" type="TileMapLayer" parent="."]
position = Vector2(100, 50)
tile_map_data = ${CELLS}
tile_set = SubResource("ts")
${layer}
`);
}

export const layerOf = (scene: TscnScene): TscnNode => scene.nodes[0]!.children[0]!;

/** The canvas items of the collision shapes that `content` mounts in the 2D view of `scene`. */
export async function shapeItems(scene: TscnScene, content: ReactNode, { collisions = true } = {}) {
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={{ collisions }}>
      <ResourceLoaderProvider loader={loaderServing({})}>
        <CanvasWorkspaceProvider workspace="2d">
          <SceneResourcesProvider
            internalResources={scene.internalResources}
            externalResources={scene.externalResources}
          >
            <SelectionProvider>{content}</SelectionProvider>
          </SceneResourcesProvider>
        </CanvasWorkspaceProvider>
      </ResourceLoaderProvider>
    </ViewShowProvider>
  );
  await settleLoads();
  await ReactThreeTestRenderer.act(async () => {});
  return renderer.scene
    .findAll((found) => found.instance.name === 'Layer_collision_shapes')
    .map((found) => found.instance as THREE.Object3D);
}

export function worldPositionOf(item: THREE.Object3D): { x: number; y: number } {
  item.updateWorldMatrix(true, false);
  const { x, y } = item.getWorldPosition(item.position.clone());
  return { x, y };
}
