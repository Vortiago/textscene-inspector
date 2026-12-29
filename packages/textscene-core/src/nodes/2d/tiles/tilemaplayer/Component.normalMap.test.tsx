/**
 * A TileMapLayer whose atlas source draws a CanvasTexture: the layer declares itself normal-mapped
 * while the CanvasTexture names a normal map (`canvas.glsl:652-665`), and samples with the
 * CanvasTexture's own filter where it names one (`texture_storage.cpp:737`).
 */
import { afterEach, describe, it, expect, vi } from 'vitest';
import './index.r3f';
import { TileMapLayer } from './Component';
import { parseTileMapLayer } from './parser';
import { subResource } from '../../../../testing/subResource';
import { mountedSlots, settleSlots } from '../../../../r3f/canvasShader/slotProps.testkit';
import {
  CANVAS_TEXTURE_REF,
  FLAT_GREY_REF,
  describeCanvasTextureItem,
  renderOnLitCanvas,
} from '../../../../r3f/testing/canvasTextureLighting';
import type { TscnInternalResource, TscnNode } from '../../../../parser/types';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

/** The header, then one cell at (0, 0): source 0, atlas (0, 0), alternative 0. */
const ONE_CELL = 'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)';

const TILE_SET = [
  subResource('TileSetAtlasSource', 'atlas', {
    texture: CANVAS_TEXTURE_REF,
    texture_region_size: 'Vector2i(8, 8)',
    '0:0/0': '0',
  }),
  subResource('TileSet', 'ts', { 'sources/0': 'SubResource("atlas")' }),
];

function layerNode(): TscnNode {
  const heading = { type: 'node', attributes: { type: 'TileMapLayer', name: 'L' } };
  return {
    rawProperties: {},
    name: 'L',
    type: 'TileMapLayer',
    children: [],
    properties: parseTileMapLayer(heading, { tile_set: 'SubResource("ts")', tile_map_data: ONE_CELL }),
  };
}

function render(wrapper: TscnInternalResource) {
  return renderOnLitCanvas(<TileMapLayer node={layerNode()} />, [...TILE_SET, wrapper]);
}

describeCanvasTextureItem('TileMapLayer', render);

/** A flat normal map of one colour, and the CanvasTexture and atlas source that draw it. */
function mappedSource(id: string, colors: string, withNormal = true): TscnInternalResource[] {
  return [
    subResource('Gradient', `Gradient_${id}`, { colors }),
    subResource('GradientTexture2D', `GradientTexture2D_${id}`, {
      gradient: `SubResource("Gradient_${id}")`,
      width: '8',
      height: '8',
    }),
    subResource('CanvasTexture', `CanvasTexture_${id}`, {
      diffuse_texture: FLAT_GREY_REF,
      ...(withNormal && { normal_texture: `SubResource("GradientTexture2D_${id}")` }),
    }),
    subResource('TileSetAtlasSource', `atlas_${id}`, {
      texture: `SubResource("CanvasTexture_${id}")`,
      texture_region_size: 'Vector2i(8, 8)',
      '0:0/0': '0',
    }),
  ];
}

/** The reference of the normal map a slot's CanvasTexture names, or null for a slot without one. */
const normalMapOf = ({ canvasTexture }: ReturnType<typeof mountedSlots>[number]) =>
  canvasTexture?.slot.normalTexture?.ref ?? null;

const rendered: Awaited<ReturnType<typeof renderOnLitCanvas>>['renderer'][] = [];

/** A layer with a cell of source 0 and one of source 1, each drawn from a source named by `sources`. */
async function renderTwoSources(sources: TscnInternalResource[]) {
  const twoCells =
    'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0)';
  const heading = { type: 'node', attributes: { type: 'TileMapLayer', name: 'L' } };
  const node: TscnNode = {
    rawProperties: {},
    name: 'L',
    type: 'TileMapLayer',
    children: [],
    properties: parseTileMapLayer(heading, { tile_set: 'SubResource("ts")', tile_map_data: twoCells }),
  };
  const tileSet = subResource('TileSet', 'ts', {
    'sources/0': 'SubResource("atlas_a")',
    'sources/1': 'SubResource("atlas_b")',
  });
  const { renderer } = await renderOnLitCanvas(<TileMapLayer node={node} />, [...sources, tileSet]);
  rendered.push(renderer);
  await settleSlots();
  await vi.waitFor(() => expect(mountedSlots()).toHaveLength(2));
}

describe('TileMapLayer with two sources', () => {
  // A slot that mounts late must not record into the next test.
  afterEach(async () => {
    await Promise.all(rendered.splice(0).map((renderer) => renderer.unmount()));
  });

  const RED = 'PackedColorArray(1, 0, 0, 1)';
  const GREEN = 'PackedColorArray(0, 1, 0, 1)';

  it('binds each run of one tile item to the normal map of its own source', async () => {
    await renderTwoSources([...mappedSource('a', RED), ...mappedSource('b', GREEN)]);
    expect(mountedSlots().map(normalMapOf)).toEqual([
      'SubResource("GradientTexture2D_a")',
      'SubResource("GradientTexture2D_b")',
    ]);
  });

  it('hands a run whose source has no normal map a CanvasTexture with none', async () => {
    await renderTwoSources([...mappedSource('a', RED), ...mappedSource('b', GREEN, false)]);
    // A run with no map to pad mounts first.
    expect(new Set(mountedSlots().map(normalMapOf))).toEqual(
      new Set(['SubResource("GradientTexture2D_a")', null])
    );
  });
});

describe('TileMapLayer with a padded CanvasTexture over an unset ViewportTexture', () => {
  it('draws no tile, as Godot does with or without its normal map', async () => {
    const sources = [
      subResource('ViewportTexture', 'unset', { viewport_path: 'NodePath("Nowhere")' }),
      subResource('Gradient', 'Gradient_n', { colors: 'PackedColorArray(1, 0, 0, 1)' }),
      subResource('GradientTexture2D', 'GradientTexture2D_n', {
        gradient: 'SubResource("Gradient_n")',
        width: '8',
        height: '8',
      }),
      subResource('CanvasTexture', 'CanvasTexture_stand_in', {
        diffuse_texture: 'SubResource("unset")',
        normal_texture: 'SubResource("GradientTexture2D_n")',
      }),
      subResource('TileSetAtlasSource', 'atlas', {
        texture: 'SubResource("CanvasTexture_stand_in")',
        texture_region_size: 'Vector2i(8, 8)',
        use_texture_padding: 'true',
        '0:0/0': '0',
      }),
      subResource('TileSet', 'ts', { 'sources/0': 'SubResource("atlas")' }),
    ];
    await renderOnLitCanvas(<TileMapLayer node={layerNode()} />, sources);
    await settleSlots();
    expect(mountedSlots()).toEqual([]);
  });
});

describe('TileMapLayer whose atlas source has no texture', () => {
  it('draws no tile and registers no light read', async () => {
    const sources = [
      subResource('TileSetAtlasSource', 'atlas', { texture_region_size: 'Vector2i(8, 8)', '0:0/0': '0' }),
      subResource('TileSet', 'ts', { 'sources/0': 'SubResource("atlas")' }),
    ];
    const canvas = await renderOnLitCanvas(<TileMapLayer node={layerNode()} />, sources);
    await settleSlots();
    expect(mountedSlots()).toEqual([]);
    expect(canvas.registerItem).not.toHaveBeenCalled();
  });
});
