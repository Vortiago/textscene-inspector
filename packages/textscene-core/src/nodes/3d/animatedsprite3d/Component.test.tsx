import * as THREE from 'three';
import ReactThreeTestRenderer, { act } from '@react-three/test-renderer';
import { describe, expect, it } from 'vitest';
import { degToRad } from '../../../godot/math/math';
import { parseTresFile } from '../../../parser/parsedResource';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { heading } from '../../../parser/testing/parserKit';
import { subResource } from '../../../testing/subResource';
import type { TscnNode } from '../../../parser/types';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { frameSceneBounds } from '../../../r3f/editorView/frameSceneBounds';
import { registeredComponent } from '../../../r3f/testing/registeredComponent';
import { manualCameraAt } from '../../../r3f/testing/renderScene';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { findMesh } from '../testing/reactThreeTestInstance';
import { quadUvWindow } from '../sprites/shared/testing/quadUvWindow';
import { parseAnimatedSprite3D } from './parser';
import './index.r3f';

const AnimatedSprite3D = registeredComponent('AnimatedSprite3D');
const TEXTURE_PATH = 'res://coin.png';
const ATLAS_PATH = 'res://sheet.png';
const FRAMES_PATH = 'res://walk.tres';
const FRAMES = subResource('SpriteFrames', 'frames', {
  animations: `[{"frames": [
    {"texture": ExtResource("coin"), "duration": 1.0},
    {"texture": SubResource("cell"), "duration": 1.0},
    {"texture": SubResource("viewport"), "duration": 1.0}
  ], "loop": true, "name": &"default", "speed": 5.0}]`,
});
const CELL = subResource('AtlasTexture', 'cell', {
  atlas: 'ExtResource("sheet")',
  region: 'Rect2(32, 0, 32, 64)',
  margin: 'Rect2(8, 4, 16, 12)',
});
const VIEWPORT = subResource('ViewportTexture', 'viewport', {});
const EXTERNAL = [
  { id: 'coin', type: 'Texture2D', path: TEXTURE_PATH },
  { id: 'sheet', type: 'Texture2D', path: ATLAS_PATH },
  { id: 'walk', type: 'SpriteFrames', path: FRAMES_PATH },
];

async function renderSprite(
  rawProperties: Record<string, string>,
  fake = createFakeResourceLoader(),
  resources = [CELL, VIEWPORT, FRAMES]
) {
  const node: TscnNode = {
    name: 'Coin',
    type: 'AnimatedSprite3D',
    rawProperties,
    children: [],
    properties: parseAnimatedSprite3D(heading('AnimatedSprite3D', { name: 'Coin' }), rawProperties),
  };
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={resources} externalResources={EXTERNAL}>
        <AnimatedSprite3D node={node}>
          <group name="Child" />
        </AnimatedSprite3D>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

const spriteFrames = { sprite_frames: 'SubResource("frames")' };

function loadFrame() {
  const fake = createFakeResourceLoader();
  fake.textures.seed(TEXTURE_PATH, new THREE.Texture({ width: 32, height: 16 }));
  return fake;
}

describe('<AnimatedSprite3D>', () => {
  it('sizes the quad from the frame texture and pixel_size', async () => {
    const renderer = await renderSprite({ ...spriteFrames, pixel_size: '0.1' }, loadFrame());
    const { geometry } = findMesh(renderer.scene);
    geometry.computeBoundingBox();
    const size = geometry.boundingBox!.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(3.2);
    expect(size.y).toBeCloseTo(1.6);
    expect(size.z).toBe(0);
  });

  it('frames an uncentred billboard on the cube around its authored origin', async () => {
    const renderer = await renderSprite(
      { ...spriteFrames, pixel_size: '1', centered: 'false', billboard: '1' },
      loadFrame()
    );
    const scene = renderer.scene.instance as THREE.Scene;
    const camera = manualCameraAt({ x: 0, y: 0, z: 5 });
    const controls = { target: new THREE.Vector3() };
    scene.updateMatrixWorld();
    frameSceneBounds(scene, camera, controls);

    const cubeRadius = 32;
    const frameMargin = 1.6;
    const halfFov = degToRad(camera.fov) / 2;
    expect(controls.target.toArray()).toEqual([0, 0, 0]);
    expect(camera.position.length()).toBeCloseTo((cubeRadius * frameMargin) / Math.tan(halfFov));
  });

  it('frames a fixed-size sprite on its authored size', async () => {
    const renderer = await renderSprite(
      { ...spriteFrames, pixel_size: '1', fixed_size: 'true' },
      loadFrame()
    );
    await renderer.advanceFrames(2, 16);
    const scene = renderer.scene.instance as THREE.Scene;
    const camera = manualCameraAt({ x: 0, y: 0, z: 5 });
    scene.updateMatrixWorld();
    frameSceneBounds(scene, camera, null);

    const quadHalfWidth = 16;
    const frameMargin = 1.6;
    const halfFov = degToRad(camera.fov) / 2;
    expect(camera.position.length()).toBeCloseTo((quadHalfWidth * frameMargin) / Math.tan(halfFov));
  });

  it('mounts the children of a node whose animation is absent', async () => {
    const renderer = await renderSprite({ ...spriteFrames, animation: '&"missing"' }, loadFrame());
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    expect(renderer.scene.findByProps({ name: 'Child' })).toBeDefined();
  });

  it('draws no quad with no SpriteFrames', async () => {
    const renderer = await renderSprite({});
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('draws no quad for a frame texture with zero size', async () => {
    const renderer = await renderSprite({ ...spriteFrames, frame: '2' });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('draws the frame when a pending texture arrives', async () => {
    const fake = createFakeResourceLoader();
    const renderer = await renderSprite(spriteFrames, fake);
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    await act(async () => {
      fake.textures._resolve(TEXTURE_PATH, new THREE.Texture({ width: 32, height: 16 }));
    });
    expect(findMesh(renderer.scene).name).toBe('Coin');
  });

  it('resolves a frame against its SpriteFrames file even when the scene uses the same ID', async () => {
    const resource = parseTresFile(`[gd_resource type="SpriteFrames" format=3]
[ext_resource type="Texture2D" path="res://other-coin.png" id="coin"]
[resource]
animations = [{"frames": [{"duration": 1.0, "texture": ExtResource("coin")}], "loop": true, "name": &"default", "speed": 5.0}]
`);
    const fake = loadFrame();
    fake.resources.seed(FRAMES_PATH, resource);
    fake.textures.seed('res://other-coin.png', new THREE.Texture({ width: 64, height: 32 }));
    const renderer = await renderSprite({ sprite_frames: 'ExtResource("walk")' }, fake);

    const { geometry } = findMesh(renderer.scene);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.getSize(new THREE.Vector3()).x).toBeCloseTo(0.64);
  });

  it('keeps the animation an earlier SpriteFrames picked (sprite_3d.cpp:1208-1234)', async () => {
    const resource = parseTresFile(`[gd_resource type="SpriteFrames" format=3]
[ext_resource type="Texture2D" path="res://other-coin.png" id="wide"]
[ext_resource type="Texture2D" path="res://coin.png" id="coin"]
[resource]
animations = [{"frames": [{"duration": 1.0, "texture": ExtResource("wide")}], "loop": true, "name": &"run", "speed": 5.0}, {"frames": [{"duration": 1.0, "texture": ExtResource("coin")}], "loop": true, "name": &"coin", "speed": 5.0}]
`);
    const early = subResource('SpriteFrames', 'early', {
      animations: '[{"frames": [], "loop": true, "name": &"coin", "speed": 5.0}]',
    });
    const fake = loadFrame();
    fake.resources.seed(FRAMES_PATH, resource);
    fake.textures.seed('res://other-coin.png', new THREE.Texture({ width: 64, height: 32 }));
    const raw = overlayPropertyWrites(
      { sprite_frames: 'SubResource("early")' },
      { sprite_frames: 'ExtResource("walk")' }
    );
    const renderer = await renderSprite(raw, fake, [early]);

    const { geometry } = findMesh(renderer.scene);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.getSize(new THREE.Vector3()).x).toBeCloseTo(0.32);
  });

  it('mirrors the U coordinates with flip_h', async () => {
    const renderer = await renderSprite({ ...spriteFrames, flip_h: 'true' }, loadFrame());
    expect(quadUvWindow(findMesh(renderer.scene).geometry)).toEqual({
      offset: { x: 1, y: 0 },
      repeat: { x: -1, y: 1 },
    });
  });

  it('writes the node modulate to the quad vertex colour', async () => {
    const renderer = await renderSprite({ ...spriteFrames, modulate: 'Color(1, 0.5, 0, 1)' }, loadFrame());
    const colour = findMesh(renderer.scene).geometry.getAttribute('color');
    const bytes = [colour.getX(0), colour.getY(0), colour.getZ(0)].map((channel) =>
      Math.round(channel * 255)
    );
    expect(bytes).toEqual([255, 127, 0]);
  });

  it('uses the declared sheet for an empty atlas with a margin and a zero axis', async () => {
    const sheet = subResource('GradientTexture2D', 'sheet', { width: '128', height: '64' });
    const cell = subResource('AtlasTexture', 'cell', {
      atlas: 'SubResource("sheet")',
      region: 'Rect2(32, 0, 32, 0)',
      margin: 'Rect2(8, 0, 16, 0)',
    });
    const renderer = await renderSprite(
      { ...spriteFrames, frame: '1', flip_h: 'true', pixel_size: '1' },
      undefined,
      [FRAMES, cell, sheet]
    );
    const { geometry } = findMesh(renderer.scene);
    expect(quadUvWindow(geometry)).toEqual({ offset: { x: 0.5, y: 0 }, repeat: { x: -0.25, y: 1 } });
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.getSize(new THREE.Vector3()).toArray()).toEqual([32, 64, 0]);
    await renderer.unmount();
  });

  it('draws the whole AtlasTexture region in the sheet UVs', async () => {
    const size = 64;
    const fake = createFakeResourceLoader();
    const atlas = new THREE.DataTexture(new Uint8Array(size * size * 4), size, size, THREE.RGBAFormat);
    fake.textures.seed(ATLAS_PATH, atlas);
    const renderer = await renderSprite({ ...spriteFrames, frame: '1' }, fake);
    expect(quadUvWindow(findMesh(renderer.scene).geometry)).toEqual({
      offset: { x: 0.5, y: 0 },
      repeat: { x: 0.5, y: 1 },
    });
  });
});
