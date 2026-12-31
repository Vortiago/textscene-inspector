import type { ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../../../parser/TscnParser';
import type { TscnScene, TscnNode } from '../../../../../parser/types';
import { CanvasWorkspaceProvider } from '../../../../../r3f/contexts/CanvasWorkspaceContext';
import { HierarchyProvider } from '../../../../../r3f/contexts/HierarchyContext';
import { YSortProvider } from '../../../../../r3f/contexts/YSortContext';
import '../../../../../r3f/sceneLiveTree';
import { createSceneGraphFromTscnScene } from '../../../../../core/SceneGraph.testkit';
import { SelectionProvider } from '../../../../../r3f/contexts/SelectionContext';
import { SceneResourcesProvider } from '../../../../../r3f/SceneResourcesContext';
import { settleLoads } from '../../../../../r3f/testing/settleLoads';
import { ViewShowProvider } from '../../../../../r3f/viewShow/ViewShowContext';
import { ResourceLoaderProvider } from '../../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../../resources/testing/createFakeResourceLoader';
import '../index';
import '../index.r3f';

const TWO_CELLS = [
  [0, 0],
  [1, 0],
] as const;

/** Cells of the tile, whose collision polygon is a square of 16 px. A coordinate fits a byte. */
const tileMapData = (cells: NonNullable<LayerOptions['cells']>) =>
  `PackedByteArray(${[0, 0, ...cells.flatMap(([x, y]) => [x, 0, y, 0, 0, 0, 0, 0, 0, 0, 0, 0])].join(', ')})`;

const GLOW = 'res://glow.png';

export interface LayerOptions {
  /** Lines of the root node, the parent of the layer. */
  root?: string;
  /** Lines of the layer. */
  layer?: string;
  /** The cells of the layer, which has (0, 0) and (1, 0) without them. */
  cells?: readonly (readonly [x: number, y: number])[];
  /** The side of a tile, 16 px without it. */
  tilePx?: number;
  /** Lines of a PointLight2D that covers the layer up to the largest z. The scene has none without them. */
  light?: string;
}

/** A scene with one TileMapLayer, `Layer`, at (100, 50) in a Node2D. */
export function layerScene({
  root = '',
  layer = '',
  cells = TWO_CELLS,
  tilePx = 16,
  light,
}: LayerOptions = {}): TscnScene {
  return new TscnParser().parse(`[gd_scene format=3]

[ext_resource type="Texture2D" path="${GLOW}" id="glow"]

[sub_resource type="TileSetAtlasSource" id="atlas"]
0:0/0 = 0
0:0/0/physics_layer_0/polygon_0/points = PackedVector2Array(-8, -8, 8, -8, 8, 8, -8, 8)

[sub_resource type="TileSet" id="ts"]
tile_size = Vector2i(${tilePx}, ${tilePx})
physics_layer_0/collision_layer = 1
sources/0 = SubResource("atlas")

[sub_resource type="CanvasItemMaterial" id="add"]
blend_mode = 1

[node name="Root" type="Node2D"]
${root}

[node name="Layer" type="TileMapLayer" parent="."]
position = Vector2(100, 50)
tile_map_data = ${tileMapData(cells)}
tile_set = SubResource("ts")
${layer}
${light === undefined ? '' : pointLight(light)}
`);
}

const pointLight = (lines: string) => `
[node name="Light" type="PointLight2D" parent="."]
position = Vector2(100, 50)
texture = ExtResource("glow")
range_z_max = 4096
${lines}
`;

export const layerOf = (scene: TscnScene): TscnNode => scene.nodes[0]!.children[0]!;

/** The canvas items of the collision shapes that `content` mounts in the 2D view of `scene`. */
export async function shapeItems(scene: TscnScene, content: ReactNode, { collisions = true } = {}) {
  const fake = createFakeResourceLoader();
  const sceneGraph = createSceneGraphFromTscnScene(scene);
  fake.textures.seed(GLOW, Object.assign(new THREE.Texture(), { image: { width: 64, height: 64 } }));
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={{ collisions }}>
      <ResourceLoaderProvider loader={fake.loader}>
        <CanvasWorkspaceProvider workspace="2d">
          <SceneResourcesProvider
            internalResources={scene.internalResources}
            externalResources={scene.externalResources}
          >
            <HierarchyProvider value={{ sceneGraph, panelId: 'shapes' }}>
              <YSortProvider>
                <SelectionProvider>{content}</SelectionProvider>
              </YSortProvider>
            </HierarchyProvider>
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
