import type { ReactNode } from 'react';
import { useThree } from '@react-three/fiber';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { TscnParser } from '../../parser/TscnParser';
import type { TscnScene } from '../../parser/types';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { drawableCells } from '../../resources/tileset/drawableCell';
import { tileSetInScene } from '../../resources/tileset/testing/readTileSet';
import { tileAnimationOffset } from '../../godot/scene/tileAnimation';
import { variant } from '../../godot/variant/value/variant';
import { variantHash } from '../../godot/variant/variantHash';
import { NodeDispatcher } from '../NodeDispatcher';
import { ClipMaskProvider } from '../canvasGroup/ClipMaskContext';
import { createClipMasking } from '../canvasGroup/clipMask';
import { canvasShaderTime } from '../shaderTime/canvasShaderTime';
import { SceneStack } from '../testing/SceneStack';
import { seedAtlasTexture } from '../testing/seedAtlasTexture';
import { settleLoads } from '../testing/settleLoads';
import { CanvasFrameStepsProvider, createCanvasFrameSteps } from '../world2D/canvasFrameSequence';
import { DEFAULT_SHADER } from './defaultShaders';
import { loadCanvasShaderDraw } from './loadCanvasShaderDraw';
import { TileShaderRun } from './TileShaderRun';
import '../nodes/index';

interface SceneOptions {
  sort?: 'root' | 'lifted';
  layer?: string;
  mode?: number;
  crop?: boolean;
  mask?: boolean;
  padded?: boolean;
}

async function mountTiles({ sort, layer = 'Layer', mode = 0, crop, mask, padded }: SceneOptions = {}) {
  const scene = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="Texture2D" path="res://tiles.png" id="1"]
[sub_resource type="AtlasTexture" id="crop"]
atlas = ExtResource("1")
region = Rect2(32, 0, 16, 32)
margin = Rect2(16, 0, 16, 0)
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ${crop ? 'SubResource("crop")' : 'ExtResource("1")'}
texture_region_size = Vector2i(16, 16)
use_texture_padding = ${padded ?? false}
0:0/animation_columns = 2
0:0/animation_mode = ${mode}
0:0/animation_frame_1/duration = 2
0:0/animation_frame_2/duration = 0.5
0:0/0 = 0
[sub_resource type="TileSet" id="tiles"]
tile_size = Vector2i(16, 16)
sources/0 = SubResource("atlas")
[node name="World" type="Node2D"]
y_sort_enabled = ${sort === 'lifted'}
[node name="${layer}" type="TileMapLayer" parent="."]
y_sort_enabled = ${!!sort}
tile_map_data = PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)
tile_set = SubResource("tiles")`);
  return mountDraw(scene, <NodeDispatcher nodes={scene.nodes} />, mask);
}

async function mountDraw(scene: TscnScene, draw: ReactNode, mask?: boolean) {
  const fake = createFakeResourceLoader();
  seedAtlasTexture(fake);
  fake.textures.seed('res://tiles.png', new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64));
  const steps = createCanvasFrameSteps();
  let clock: ReturnType<typeof canvasShaderTime>;
  function Clock() {
    clock = canvasShaderTime(useThree((state) => state.gl));
    return null;
  }
  await loadCanvasShaderDraw();
  const clip = mask ? createClipMasking().maskOf('clipAndDraw', new THREE.Texture()) : null;
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack scene={scene} loader={fake.loader} workspace="2d">
      <CanvasFrameStepsProvider steps={steps}>
        <Clock />
        <ClipMaskProvider value={clip}>{draw}</ClipMaskProvider>
      </CanvasFrameStepsProvider>
    </SceneStack>
  );
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  await vi.waitFor(() => expect(renderer.scene.findAllByType('Mesh').length).toBeGreaterThan(0));
  return (time: number) => {
    clock.set(clock.frame + 1, time, 3600);
    for (const write of steps.recordWriters) write();
    const batches: THREE.InstancedBufferGeometry[] = [];
    renderer.scene.instance.traverse((object) => {
      if (object instanceof THREE.Mesh && object.geometry instanceof THREE.InstancedBufferGeometry) {
        batches.push(object.geometry);
      }
    });
    return batches;
  };
}

function sourceOf(geometry: THREE.InstancedBufferGeometry, index = 0) {
  const source = geometry.getAttribute('attrib_F');
  return [source.getX(index), source.getY(index)];
}

describe('TileShaderRun instance records', () => {
  it('plays the accepted frames when a PNG arrives after the TileSet was decoded', async () => {
    const scene = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="Texture2D" path="res://tiles.png" id="1"]
[sub_resource type="TileSetAtlasSource" id="atlas"]
texture = ExtResource("1")
texture_region_size = Vector2i(16, 16)
0:0/size_in_atlas = Vector2i(5, 1)
1:0/animation_frame_1/duration = 2
1:0/animation_frame_3/duration = 3
1:0/0 = 0
[sub_resource type="TileSet" id="tiles"]
sources/0 = SubResource("atlas")
[node name="Layer" type="TileMapLayer"]
tile_set = SubResource("tiles")`);
    const model = tileSetInScene('SubResource("tiles")', scene.internalResources, scene.externalResources)!;
    const source = model.sources.get(0)!;
    expect(source.tiles.get('0:0')!.sizeInAtlas.x).toBe(5);
    const origin = { x: 0, y: 0 };
    const cells = drawableCells(model, [
      { coords: origin, atlasCoords: { x: 1, y: 0 }, sourceId: 0, alternativeId: 0 },
    ]);
    const at = await mountDraw(
      scene,
      <TileShaderRun
        shader={DEFAULT_SHADER}
        source={source}
        cells={cells}
        tileSet={model}
        finalModulate={{ r: 1, g: 1, b: 1, a: 1 }}
        sampler={{ filter: 0, repeat: 0 }}
        renderOrder={0}
        itemOrigin={origin}
      />
    );
    expect(sourceOf(at(0)[0]!)[0]).toBeCloseTo(19 / 72);
    expect(sourceOf(at(1)[0]!)[0]).toBeCloseTo(37 / 72);
    expect(sourceOf(at(3)[0]!)[0]).toBeCloseTo(19 / 72);
  });

  it('changes only the source in the same two instances and uploads only at boundaries', async () => {
    const at = await mountTiles();
    const first = at(0);
    expect(first).toHaveLength(1);
    const batch = first[0]!;
    expect(batch.instanceCount).toBe(2);
    const buffer = (batch.getAttribute('attrib_F') as THREE.InterleavedBufferAttribute).data;
    const version = buffer.version;
    expect(sourceOf(batch)).toEqual([0, 0]);
    expect(at(0.75)[0]).toBe(batch);
    expect(buffer.version).toBe(version);
    expect(at(1)[0]).toBe(batch);
    expect(buffer.version).toBe(version + 1);
    expect(sourceOf(batch)).toEqual([0.25, 0]);
    expect(sourceOf(batch, 1)).toEqual([0.25, 0]);
    expect(at(2)[0]).toBe(batch);
    expect(buffer.version).toBe(version + 1);
    expect(at(3.2)[0]).toBe(batch);
    expect(sourceOf(batch)).toEqual([0, 0.25]);
    expect(batch.instanceCount).toBe(2);
    expect((batch.getAttribute('attrib_F') as THREE.InterleavedBufferAttribute).data).toBe(buffer);
  });

  it('retains the geometry and instance count as the AtlasTexture crop hides and reveals frames', async () => {
    const at = await mountTiles({ crop: true });
    const batch = at(0)[0]!;
    expect(batch.instanceCount).toBe(2);
    const destination = batch.getAttribute('attrib_E');
    const source = batch.getAttribute('attrib_F');
    expect([source.getZ(0), source.getW(0)]).toEqual([0, 0]);
    expect(destination.getZ(0)).toBe(0);
    expect(at(2)[0]).toBe(batch);
    expect(sourceOf(batch)).toEqual([0.5, 0]);
    expect(destination.getZ(0)).toBeCloseTo(16);
    expect(at(3.2)[0]).toBe(batch);
    expect(destination.getZ(0)).toBe(0);
    expect([source.getZ(0), source.getW(0)]).toEqual([0, 0]);
  });

  it('includes visible slices in the bounds that lights read before a hidden slice changes', async () => {
    const at = await mountTiles({ crop: true });
    const opening = at(0)[0]!.boundingBox!.clone();
    expect(opening.max.x - opening.min.x).toBeCloseTo(16);
    expect(opening.max.y - opening.min.y).toBeCloseTo(32);
    expect(at(2)[0]!.boundingBox).toEqual(opening);
    expect(at(3.2)[0]!.boundingBox).toEqual(opening);
  });

  it('updates the padded source of both the owner and its clip mask', async () => {
    const at = await mountTiles({ mask: true, padded: true });
    const batches = at(0);
    expect(batches).toHaveLength(2);
    for (const batch of batches) expect(sourceOf(batch)[0]).toBeCloseTo(1 / 72);
    at(1);
    for (const batch of batches) expect(sourceOf(batch)[0]).toBeCloseTo(19 / 72);
  });

  it.each(['root', 'lifted'] as const)(
    'uses the layer path and local cell centre for each %s y-sorted row',
    async (sort) => {
      const at = await mountTiles({ sort, mode: -7 });
      const batches = at(0);
      expect(batches).toHaveLength(2);
      const id = BigInt(variantHash(variant('STRING', 'World/Layer')));
      for (const [row, batch] of batches.entries()) {
        const offset = tileAnimationOffset({ x: 8, y: 8 + row * 16 }, id, 3.5);
        expect(at(offset + 0.999)[row]).toBe(batch);
        expect(sourceOf(batch)).toEqual([0, 0]);
        expect(at(offset + 1)[row]).toBe(batch);
        expect(sourceOf(batch)).toEqual([0.25, 0]);
        expect(at(offset + 3)[row]).toBe(batch);
        expect(sourceOf(batch)).toEqual([0, 0.25]);
      }
    }
  );

  it('keeps the random pattern on reload and seeds a different layer independently', async () => {
    const pattern = async (layer: string) => {
      const at = await mountTiles({ mode: 1, layer });
      return [0, 0.5, 1, 2, 3].map((time) => sourceOf(at(time)[0]!));
    };
    const original = await pattern('Layer');
    expect(await pattern('Layer')).toEqual(original);
    expect(await pattern('Other')).not.toEqual(original);
  });
});
