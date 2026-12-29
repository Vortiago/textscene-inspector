import type { ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../../../parser/TscnParser';
import type { TscnScene, TscnNode } from '../../../../../parser/types';
import { CanvasWorkspaceProvider } from '../../../../../r3f/contexts/CanvasWorkspaceContext';
import { SelectionProvider } from '../../../../../r3f/contexts/SelectionContext';
import { SceneResourcesProvider } from '../../../../../r3f/SceneResourcesContext';
import { settleLoads } from '../../../../../r3f/testing/settleLoads';
import { ViewShowProvider } from '../../../../../r3f/viewShow/ViewShowContext';
import { ResourceLoaderProvider } from '../../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../../resources/testing/createFakeResourceLoader';
import '../index';
import '../index.r3f';

/** Cells (0, 0) and (1, 0) of a 16 px tile whose collision polygon is the whole cell. */
const CELLS = 'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)';

const GLOW = 'res://glow.png';

export interface LayerOptions {
  /** Lines of the root node, the parent of the layer. */
  root?: string;
  /** Lines of the layer. */
  layer?: string;
  /** Lines of a PointLight2D that covers the layer up to the largest z. The scene has none without them. */
  light?: string;
}

/** A scene with one TileMapLayer, `Layer`, at (100, 50) in a Node2D. */
export function layerScene({ root = '', layer = '', light }: LayerOptions = {}): TscnScene {
  return new TscnParser().parse(`[gd_scene format=3]

[ext_resource type="Texture2D" path="${GLOW}" id="glow"]

[sub_resource type="TileSetAtlasSource" id="atlas"]
0:0/0 = 0
0:0/0/physics_layer_0/polygon_0/points = PackedVector2Array(-8, -8, 8, -8, 8, 8, -8, 8)

[sub_resource type="TileSet" id="ts"]
physics_layer_0/collision_layer = 1
sources/0 = SubResource("atlas")

[sub_resource type="CanvasItemMaterial" id="add"]
blend_mode = 1

[node name="Root" type="Node2D"]
${root}

[node name="Layer" type="TileMapLayer" parent="."]
position = Vector2(100, 50)
tile_map_data = ${CELLS}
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
  fake.textures.seed(GLOW, Object.assign(new THREE.Texture(), { image: { width: 64, height: 64 } }));
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={{ collisions }}>
      <ResourceLoaderProvider loader={fake.loader}>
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
