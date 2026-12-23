import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import type { Rect2 } from '../godot/math/rect2';
import type { Vector2 } from '../godot/math/vector';
import { TscnParser } from '../parser/TscnParser';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader';
import { imageSize, type ImageSize } from '../resources/formats/image/imagePixels';
import { mountedSlots, settleSlots } from './canvasShader/slotProps.testkit';
import type { CanvasShaderCommand } from './canvasShader/canvasCommands';
import { SceneStack } from './testing/SceneStack';
import { NodeDispatcher } from './NodeDispatcher';
import { ControlCanvasLayer } from './controls/index';
import { settleLoads } from './testing/settleLoads';
import './nodes/index';

vi.mock('./canvasShader/CanvasShaderSlot', async () =>
  (await import('./canvasShader/slotProps.testkit')).recordingSlotModule()
);

const SHEET = { width: 64, height: 48 };

const WHOLE = { x: 0, y: 0, w: SHEET.width, h: SHEET.height };
/** The size of the cell, from the top left of the sheet. */
const TOP_LEFT = { x: 0, y: 0, w: 24, h: 20 };

const OUTSIDE = 'SubResource("Outside")';

const RESOURCES = `[sub_resource type="Gradient" id="Ramp"]

[sub_resource type="GradientTexture2D" id="Sheet"]
gradient = SubResource("Ramp")
width = ${SHEET.width}
height = ${SHEET.height}

[sub_resource type="AtlasTexture" id="Cell"]
atlas = SubResource("Sheet")
region = Rect2(24, 12, 24, 20)

[sub_resource type="CanvasTexture" id="Outside"]
diffuse_texture = SubResource("Cell")

[sub_resource type="StyleBoxTexture" id="Box"]
texture = SubResource("Outside")

[sub_resource type="SpriteFrames" id="Frames"]
animations = [{
"frames": [{
"duration": 1.0,
"texture": SubResource("Outside")
}],
"loop": true,
"name": &"default",
"speed": 5.0
}]

[sub_resource type="QuadMesh" id="Quad"]
size = Vector2(24, 20)

[sub_resource type="TileSetAtlasSource" id="Source"]
texture = SubResource("Outside")
texture_region_size = Vector2i(12, 10)
use_texture_padding = false
1:1/0 = 0

[sub_resource type="TileSet" id="Tiles"]
tile_size = Vector2i(12, 10)
sources/0 = SubResource("Source")

[sub_resource type="TileSetAtlasSource" id="PaddedSource"]
texture = SubResource("Outside")
texture_region_size = Vector2i(12, 10)
1:1/0 = 0

[sub_resource type="TileSet" id="PaddedTiles"]
tile_size = Vector2i(12, 10)
sources/0 = SubResource("PaddedSource")
`;

/** The texels between the least and the greatest coordinate of `uvs`, which read the image top row first. */
function texelsBetween(uvs: readonly Vector2[], { width, height }: ImageSize): Rect2 {
  const xs = uvs.map(({ x }) => x * width);
  const ys = uvs.map(({ y }) => y * height);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** What the map of a painter's mesh samples, or nothing for a mesh with no map. */
function meshSamples({ geometry, material }: THREE.Mesh): Sampled[] {
  const { map } = material as THREE.MeshBasicMaterial;
  if (!map) return [];
  const uv = geometry.getAttribute('uv');
  const uvs = Array.from({ length: uv.count }, (_, i) => ({
    x: uv.getX(i) * map.repeat.x + map.offset.x,
    y: 1 - (uv.getY(i) * map.repeat.y + map.offset.y),
  }));
  const image = imageSize(map.image)!;
  return [{ image, texels: texelsBetween(uvs, image) }];
}

function commandSamples(command: CanvasShaderCommand, texture: THREE.Texture): Sampled {
  const image = imageSize(texture.image)!;
  const texels = command.kind === 'rect' ? command.region.source : texelsBetween(command.arrays.uvs, image);
  return { image, texels };
}

interface Sampled {
  readonly image: ImageSize;
  readonly texels: Rect2;
}

/** What each textured draw of a scene with one node samples. */
async function samplesOf(node: string): Promise<Sampled[]> {
  const { nodes, ...scene } = new TscnParser().parse(`[gd_scene format=3]\n\n${RESOURCES}\n${node}`);
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack scene={scene} loader={createFakeResourceLoader().loader} workspace="2d">
      <NodeDispatcher nodes={nodes} />
      <ControlCanvasLayer nodes={nodes} />
    </SceneStack>
  );
  await settleSlots();
  await settleLoads();
  const slots = mountedSlots().flatMap(({ commands, texture }) =>
    texture ? commands.map((command) => commandSamples(command, texture)) : []
  );
  const meshes = renderer.scene
    .findAllByType('Mesh')
    .flatMap(({ instance }) => meshSamples(instance as THREE.Mesh));
  await renderer.unmount();
  return [...slots, ...meshes];
}

const node = (type: string, ...properties: string[]) =>
  `[node name="Drawn" type="${type}"]\n${properties.join('\n')}\n`;
const control = (type: string, ...properties: string[]) =>
  node(type, 'offset_right = 120.0', 'offset_bottom = 90.0', ...properties);

/** The tile at 1:1 of the atlas source 0. */
const ONE_TILE = 'tile_map_data = PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0)';

// Each rect is what Godot 4.6.3 samples of a sheet whose texels hold their own coordinates.
describe('a CanvasTexture around an AtlasTexture', () => {
  it.each<[string, string, Rect2]>([
    ['TextureRect', control('TextureRect', `texture = ${OUTSIDE}`, 'expand_mode = 1'), WHOLE],
    [
      'tiled TextureRect',
      control('TextureRect', `texture = ${OUTSIDE}`, 'expand_mode = 1', 'stretch_mode = 1'),
      { x: 0, y: 0, w: 120, h: 90 },
    ],
    [
      'covering TextureRect',
      control('TextureRect', `texture = ${OUTSIDE}`, 'expand_mode = 1', 'stretch_mode = 6'),
      { x: 0, y: 1, w: 24, h: 18 },
    ],
    [
      'TextureButton',
      control(
        'TextureButton',
        `texture_normal = ${OUTSIDE}`,
        'ignore_texture_size = true',
        'stretch_mode = 0'
      ),
      TOP_LEFT,
    ],
    [
      'linear TextureProgressBar',
      control('TextureProgressBar', `texture_progress = ${OUTSIDE}`, 'value = 50.0'),
      { x: 0, y: 0, w: 12, h: 20 },
    ],
    [
      'radial TextureProgressBar',
      control('TextureProgressBar', `texture_progress = ${OUTSIDE}`, 'value = 80.0', 'fill_mode = 4'),
      WHOLE,
    ],
    [
      'full radial TextureProgressBar',
      control('TextureProgressBar', `texture_progress = ${OUTSIDE}`, 'value = 100.0', 'fill_mode = 4'),
      TOP_LEFT,
    ],
    ['icon of an ItemList', control('ItemList', 'item_count = 1', `item_0/icon = ${OUTSIDE}`), TOP_LEFT],
    ['layer of a TextureProgressBar', control('TextureProgressBar', `texture_under = ${OUTSIDE}`), WHOLE],
    [
      'stretched layer of a TextureProgressBar',
      control('TextureProgressBar', `texture_under = ${OUTSIDE}`, 'nine_patch_stretch = true'),
      TOP_LEFT,
    ],
    ['NinePatchRect', control('NinePatchRect', `texture = ${OUTSIDE}`, 'patch_margin_left = 6'), WHOLE],
    ['StyleBoxTexture', control('Panel', 'theme_override_styles/panel = SubResource("Box")'), WHOLE],
    ['icon of a Button', control('Button', `icon = ${OUTSIDE}`), WHOLE],
    ['expanded icon of a Button', control('Button', `icon = ${OUTSIDE}`, 'expand_icon = true'), WHOLE],
    ['Sprite2D', node('Sprite2D', `texture = ${OUTSIDE}`), TOP_LEFT],
    [
      'frame of a Sprite2D',
      node('Sprite2D', `texture = ${OUTSIDE}`, 'hframes = 2', 'frame = 1'),
      { x: 12, y: 0, w: 12, h: 20 },
    ],
    [
      'region of a Sprite2D',
      node('Sprite2D', `texture = ${OUTSIDE}`, 'region_enabled = true', 'region_rect = Rect2(10, 6, 30, 24)'),
      { x: 10, y: 6, w: 30, h: 24 },
    ],
    ['AnimatedSprite2D', node('AnimatedSprite2D', 'sprite_frames = SubResource("Frames")'), TOP_LEFT],
    ['TouchScreenButton', node('TouchScreenButton', `texture_normal = ${OUTSIDE}`), WHOLE],
    [
      'Polygon2D',
      node('Polygon2D', `texture = ${OUTSIDE}`, 'polygon = PackedVector2Array(0, 0, 24, 0, 24, 20, 0, 20)'),
      WHOLE,
    ],
    ['MeshInstance2D', node('MeshInstance2D', `texture = ${OUTSIDE}`, 'mesh = SubResource("Quad")'), WHOLE],
    [
      'Line2D',
      node('Line2D', `texture = ${OUTSIDE}`, 'texture_mode = 2', 'points = PackedVector2Array(0, 0, 60, 0)'),
      WHOLE,
    ],
    [
      'tile without padding',
      node('TileMapLayer', ONE_TILE, 'tile_set = SubResource("Tiles")'),
      { x: 12, y: 10, w: 12, h: 10 },
    ],
  ])('draws the sheet, not the cell: %s', async (_, scene, texels) => {
    const [sampled, ...others] = await samplesOf(scene);
    expect(others).toEqual([]);
    expect(sampled?.image).toEqual(SHEET);
    for (const side of ['x', 'y', 'w', 'h'] as const)
      expect(sampled!.texels[side]).toBeCloseTo(texels[side], 3);
  });

  it('draws the cell on a padded tile, whose copy reads the image', async () => {
    const [sampled] = await samplesOf(
      node('TileMapLayer', ONE_TILE, 'tile_set = SubResource("PaddedTiles")')
    );
    // Two by two tiles of the 24 by 20 cell, each with one texel of padding on every side.
    expect(sampled).toEqual({ image: { width: 28, height: 24 }, texels: { x: 15, y: 13, w: 12, h: 10 } });
  });
});
