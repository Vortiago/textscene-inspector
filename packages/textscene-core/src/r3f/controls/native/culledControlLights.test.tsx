import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { expect, it } from 'vitest';
import { createSceneGraphFromTscnScene } from '../../../core/SceneGraph.testkit';
import { TscnParser } from '../../../parser/TscnParser';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { canvasColorSpaceOf } from '../../canvasColorSpace';
import { CanvasLighting2DProvider } from '../../lighting2d/CanvasLighting2D';
import { LIGHT_PASS_LAYER } from '../../lighting2d/lightPassLayers';
import { DispatchedScene } from '../../testing/DispatchedScene';
import { settleLoads } from '../../testing/settleLoads';
import { worldPosition } from './testing/ownIcon';
import '../../nodes/index';
import '../index';

const SCROLL_CONTAINER = `[node name="Wrapper" type="ScrollContainer" parent="."]
offset_left = 60.0
offset_top = 200.0
offset_right = 260.0
offset_bottom = 400.0
scroll_vertical = 100

[node name="Child" type="Control" parent="Wrapper"]
custom_minimum_size = Vector2(180, 600)
`;

const GRAPH_EDIT = `[node name="Wrapper" type="GraphEdit" parent="."]
offset_left = 400.0
offset_top = 200.0
offset_right = 800.0
offset_bottom = 500.0
scroll_offset = Vector2(40, 100)

[node name="Child" type="GraphNode" parent="Wrapper"]
position_offset = Vector2(-300, -180)
`;

const ITEM_LIST = `[node name="Wrapper" type="ItemList" parent="."]
offset_left = 60.0
offset_top = 200.0
offset_right = 260.0
offset_bottom = 400.0
item_count = 1
item_0/text = "Item"

[node name="Child" type="Control" parent="Wrapper"]
offset_left = 10.0
offset_top = 20.0
`;

/** Where the one light below `Wrapper` lights from, in Godot's pixels, with the wrapper at `alpha`. */
async function lightPlace(wrapper: string, alpha: number): Promise<number[]> {
  const parsed = new TscnParser().parse(`[gd_scene format=3]

[sub_resource type="Gradient" id="ramp"]

[sub_resource type="GradientTexture2D" id="cookie"]
gradient = SubResource("ramp")

[node name="Root" type="Node2D"]

${wrapper.replace('\n\n', `\nmodulate = Color(1, 1, 1, ${alpha})\n\n`)}
[node name="Light" type="PointLight2D" parent="Wrapper/Child"]
position = Vector2(90, 200)
texture = SubResource("cookie")
`);
  const renderer = await ReactThreeTestRenderer.create(
    <CanvasLighting2DProvider space={canvasColorSpaceOf(false)} canvasModulate={{ r: 1, g: 1, b: 1, a: 1 }}>
      <DispatchedScene
        sceneGraph={createSceneGraphFromTscnScene(parsed)}
        loader={createFakeResourceLoader().loader}
        workspace="2d"
        drawsControls
      />
    </CanvasLighting2DProvider>
  );
  await settleLoads();
  const lightLayer = new THREE.Layers();
  lightLayer.set(LIGHT_PASS_LAYER);
  const lights = renderer.scene
    .findAllByType('Mesh')
    .map(({ instance }) => instance as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>)
    .filter(({ layers, material }) => layers.test(lightLayer) && material.uniforms.uCookie);
  expect(lights).toHaveLength(1);
  const { x, y } = worldPosition(lights[0]!);
  await renderer.unmount();
  return [x, -y];
}

it.each([
  // scroll_container.cpp:372-382
  ['ScrollContainer', SCROLL_CONTAINER, [60 + 90, 200 - 100 + 200]],
  // graph_edit.cpp:407,446-448
  [
    'GraphEdit',
    GRAPH_EDIT,
    // The load clamps the scroll offset to minus the size.
    [400 - 300 + 400 + 90, 200 - 180 + 300 + 200],
  ],
  // item_list.cpp:1429-1435
  [
    'ItemList',
    ITEM_LIST,
    // The scroll moves the items that the list draws, not its children.
    [60 + 10 + 90, 200 + 20 + 200],
  ],
])('lights below a culled %s from the place it has below a shown one', async (_, wrapper, place) => {
  expect(await lightPlace(wrapper, 0)).toEqual(place);
  expect(await lightPlace(wrapper, 1)).toEqual(place);
});
