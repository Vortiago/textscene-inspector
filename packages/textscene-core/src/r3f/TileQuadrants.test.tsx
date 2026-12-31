/**
 * Each rendering quadrant of a tile layer is one or more canvas items, each split off at a change
 * of tile material or `z_index`. Each declares its own lit item to the per-item light cap and draws
 * after the item before it, in its own z bucket and with its own material.
 */
import type { Vector2 } from '../godot/math/vector';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TileQuadrants } from './TileQuadrants';
import { ResourceLoaderProvider } from '../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../resources/testing/createFakeResourceLoader';
import { CanvasLighting2DContext, INERT_CANVAS_LIGHTING } from './lighting2d/lightPassContext';
import type { CappedItem } from './lighting2d/itemLightCap';
import type { PlacedCell } from '../nodes/2d/tiles/shared/tileData';
import { drawableCells } from '../resources/tileset/drawableCell';
import { canvasItemMaterialOf } from '../resources/materials/canvasitemmaterial/decode';
import {
  defaultTileData,
  type AlternativeTileModel,
  type AtlasSourceModel,
  type AtlasTileModel,
  type TileSetModel,
} from '../resources/tileset/types';
import { CanvasItemProvider } from './components/CanvasItemGroup';
import { canvasRenderOrder } from './canvasPaintOrder';
import { CanvasModulateContext } from './canvasModulate';
import { WHITE_MODULATE } from './canvasItemModulate';
import { canvasColorSpaceOf, CanvasColorSpaceProvider, type CanvasColorSpace } from './canvasColorSpace';
import { type CanvasItemMaterialProperties } from '../resources/materials/canvasitemmaterial/types';
import type { Rgba } from '../godot/math/math';
import { CanvasItemMaterialBlendMode, CanvasItemMaterialLightMode } from '../godot/scene/canvasItemMaterial';
import { tileTextureAt } from '../resources/tileset/testing/tileTexture';
import { materialShaderOf } from './canvasShader/materialShader';
import { mountedSlots, settleSlots } from './canvasShader/slotProps.testkit';
import { subResource } from '../testing/subResource';
import * as atlasBuild from '../resources/textures/atlastexture/build';
import { texture2DPlaceholder } from '../resources/textures/texture2DPlaceholder';

vi.mock('./canvasShader/CanvasShaderSlot', async () =>
  (await import('./canvasShader/slotProps.testkit')).recordingSlotModule()
);

function canvasItemMaterial(overrides: Partial<CanvasItemMaterialProperties>): CanvasItemMaterialProperties {
  return { ...canvasItemMaterialOf({ type: 'CanvasItemMaterial', data: {} })!, ...overrides };
}

const ADD = canvasItemMaterial({ blendMode: CanvasItemMaterialBlendMode.ADD });
const UNSHADED = canvasItemMaterial({ lightMode: CanvasItemMaterialLightMode.UNSHADED });

/**
 * The tile at atlas (0, 0): alternative 0 at TileData defaults, 1 at z_index 2, 2 with an additive
 * material, 3 with a ShaderMaterial, 4 with an unshaded material and 5 tinted red.
 */
const ALTERNATIVES: Partial<AlternativeTileModel>[] = [
  {},
  { zIndex: 2 },
  { material: { properties: ADD, shader: null } },
  { material: { properties: null, shader: null } },
  { material: { properties: UNSHADED, shader: null } },
  { modulate: { r: 1, g: 0, b: 0, a: 1 } },
];

const BASE_TILE: AtlasTileModel = {
  sizeInAtlas: { x: 1, y: 1 },
  animation: null,
  alternatives: new Map(ALTERNATIVES.map((data, altId) => [altId, { ...defaultTileData(), ...data }])),
};

function atlasSource(id: number): AtlasSourceModel {
  return {
    texture: tileTextureAt(`res://source${id}.png`),
    margins: { x: 0, y: 0 },
    separation: { x: 0, y: 0 },
    textureRegionSize: { x: 16, y: 16 },
    usesTexturePadding: false,
    tiles: new Map([['0:0', BASE_TILE]]),
  };
}

/** The source whose texture fails to load. */
const FAILED_SOURCE = 2;

/** A square 16 px tileset with atlas sources 0 and 1, and source 2, whose texture fails to load. */
const MODEL: TileSetModel = {
  usesUvClipping: false,
  occlusionLayers: [],
  physicsLayerCount: 0,
  shape: 0,
  layout: 0,
  offsetAxis: 0,
  tileSize: { x: 16, y: 16 },
  sources: new Map([
    [0, atlasSource(0)],
    [1, atlasSource(1)],
    [FAILED_SOURCE, atlasSource(FAILED_SOURCE)],
  ]),
  sceneSources: new Map(),
};

function cell(sourceId: number, x: number, y: number, alternativeId = 0): PlacedCell {
  return { coords: { x, y }, sourceId, atlasCoords: { x: 0, y: 0 }, alternativeId };
}

/** The layer's canvas key: the world canvas at its `z_final`, fifth in the draw walk. */
const layerKey = (zFinal: number) => canvasRenderOrder({ layerRank: 0, zFinal, sequence: 5 });

interface Layer {
  model?: TileSetModel;
  zFinal?: number;
  material?: CanvasItemMaterialProperties | null;
  canvasModulate?: Rgba;
  selfTint?: Rgba;
  space?: CanvasColorSpace;
  canvasItemsPosition?: Vector2;
}

function render(
  quadrants: readonly (readonly PlacedCell[])[],
  {
    zFinal = 0,
    material = null,
    canvasModulate = WHITE_MODULATE,
    selfTint = WHITE_MODULATE,
    space = canvasColorSpaceOf(false),
    model = MODEL,
    canvasItemsPosition = { x: 0, y: 0 },
  }: Layer = {}
) {
  const fake = createFakeResourceLoader();
  for (const id of MODEL.sources.keys()) {
    const texture = new THREE.Texture();
    (texture as unknown as { image: { width: number; height: number } }).image = { width: 16, height: 16 };
    fake.textures.seed(`res://source${id}.png`, id === FAILED_SOURCE ? null : texture);
  }
  const registerCappedItem = vi.fn((_item: CappedItem) => () => {});
  const lighting = { ...INERT_CANVAS_LIGHTING, registerCappedItem };
  const wrap = (children: ReactNode) => (
    <ResourceLoaderProvider loader={fake.loader}>
      <CanvasLighting2DContext.Provider value={lighting}>
        <CanvasModulateContext.Provider value={canvasModulate}>
          <CanvasColorSpaceProvider value={space}>
            <CanvasItemProvider value={layerKey(zFinal)}>{children}</CanvasItemProvider>
          </CanvasColorSpaceProvider>
        </CanvasModulateContext.Provider>
      </CanvasLighting2DContext.Provider>
    </ResourceLoaderProvider>
  );
  const tree = ReactThreeTestRenderer.create(
    wrap(
      <TileQuadrants
        quadrants={quadrants.map((cells) => ({
          canvasItemsPosition,
          cells: drawableCells(model, cells),
        }))}
        model={model}
        selfTint={selfTint}
        material={material}
        shader={null}
        materialShader={materialShaderOf({ properties: material, shader: null })}
        lightMask={1}
        zFinal={zFinal}
        sampler={{ filter: 2, repeat: 1 }}
      />
    )
  );
  return { tree, registerCappedItem };
}

type Rendered = Awaited<ReturnType<typeof render>['tree']>;

const rendered: Rendered[] = [];

// A slot that mounts late must not record into the next test.
afterEach(async () => {
  await Promise.all(rendered.splice(0).map((renderer) => renderer.unmount()));
});

/** The slots once `count` of them mount, which wait on their atlas textures. */
async function slotsOnceMounted(tree: Promise<Rendered>, count: number) {
  rendered.push(await tree);
  await settleSlots();
  await vi.waitFor(() => expect(mountedSlots()).toHaveLength(count));
  return mountedSlots();
}

const firstOrders = (slots: ReturnType<typeof mountedSlots>) => slots.map((slot) => slot.firstOrder);

/** The `renderOrder` of each group the canvas items of the layer draw in, in tree order. */
const canvasKeysOf = (renderer: Rendered) =>
  renderer.scene.findAllByType('Group').map((group) => group.instance.renderOrder);

describe('<TileQuadrants>', () => {
  it.each([false, true])(
    'samples the uncut placeholder on either side of a CanvasTexture (padding %s)',
    async (usesTexturePadding) => {
      const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
      const source = (outside: boolean) => {
        const sheet = 'SubResource("sheet")';
        const atlas = 'SubResource("atlas")';
        const canvas = 'SubResource("canvas")';
        const texture = tileTextureAt(outside ? canvas : atlas, [
          subResource('NoiseTexture2D', 'sheet', { width: '128', height: '64' }),
          subResource('AtlasTexture', 'atlas', {
            atlas: outside ? sheet : canvas,
            region: 'Rect2(2, 3, 4096, 2048)',
          }),
          subResource('CanvasTexture', 'canvas', {
            diffuse_texture: outside ? atlas : sheet,
            texture_filter: '1',
            texture_repeat: '2',
          }),
        ]);
        return { ...atlasSource(0), texture, usesTexturePadding };
      };
      try {
        const model = {
          ...MODEL,
          sources: new Map([
            [0, source(false)],
            [1, source(true)],
          ]),
        };
        const { tree } = render([[cell(0, 0, 0), cell(1, 1, 0)]], { model });
        rendered.push(await tree);
        expect(crop).not.toHaveBeenCalled();
        const slots = mountedSlots();
        expect(slots).toHaveLength(2);
        slots.forEach(({ texture, commands, sampler, canvasTexture }, i) => {
          expect(texture).toBe(texture2DPlaceholder());
          const point = usesTexturePadding ? { x: 1, y: 1 } : i === 0 ? { x: 2, y: 3 } : { x: 0, y: 0 };
          expect(commands).toMatchObject([{ kind: 'rect', region: { source: { ...point, w: 16, h: 16 } } }]);
          const usesCanvas = !usesTexturePadding || i === 1;
          expect(sampler).toEqual(usesCanvas ? { filter: 1, repeat: 2 } : { filter: 2, repeat: 1 });
          expect(Boolean(canvasTexture)).toBe(usesCanvas);
        });
      } finally {
        crop.mockRestore();
      }
    }
  );

  it('moves the canvas item of a quadrant to its origin', async () => {
    const { tree } = render([[cell(0, 0, 0)]], { canvasItemsPosition: { x: 24, y: 40 } });
    const [item] = (await tree).scene.findAll(({ instance }) => 'canvasStep' in instance.userData);
    expect(item!.instance.position.toArray()).toEqual([24, -40, 0]);
  });

  it('declares one lit item per quadrant', async () => {
    const { tree, registerCappedItem } = render([[cell(0, 0, 0)], [cell(0, 16, 0)], [cell(1, 0, 16)]]);
    await tree;
    expect(registerCappedItem).toHaveBeenCalledTimes(3);
  });

  it("declares each quadrant at the layer's z_final", async () => {
    const { tree, registerCappedItem } = render([[cell(0, 0, 0)]], { zFinal: 3 });
    await tree;
    expect(registerCappedItem.mock.calls[0]![0].placement.z).toBe(3);
  });

  it('draws every batch of a quadrant after the batches of the quadrant before it', async () => {
    const { tree } = render([[cell(0, 0, 0), cell(1, 1, 0)], [cell(0, 16, 0)]]);
    expect(firstOrders(await slotsOnceMounted(tree, 3))).toEqual([0, 1, 2]);
  });

  it("draws a quadrant's cells in order across sources, one batch per run of a source", async () => {
    const { tree } = render([[cell(0, 0, 0), cell(1, 1, 0), cell(0, 2, 0)]]);
    const slots = await slotsOnceMounted(tree, 3);

    expect(firstOrders(slots)).toEqual([0, 1, 2]);
    expect(slots.map((slot) => slot.commands.length)).toEqual([1, 1, 1]);
  });

  it('declares no lit item for a layer with no quadrant', async () => {
    const { tree, registerCappedItem } = render([]);
    await tree;
    expect(registerCappedItem).not.toHaveBeenCalled();
  });

  it("declares a tile with its own z_index at the layer's z_final plus it", async () => {
    const { tree, registerCappedItem } = render([[cell(0, 0, 0), cell(0, 1, 0, 1)]], { zFinal: 3 });
    await tree;
    expect(registerCappedItem.mock.calls.map((call) => call[0].placement.z)).toEqual([3, 5]);
  });

  it("draws a tile with its own z_index in that z's bucket, at the layer's place in the walk", async () => {
    const { tree } = render([[cell(0, 0, 0), cell(0, 1, 0, 1)]], { zFinal: 3 });
    await slotsOnceMounted(tree, 2);

    expect(canvasKeysOf(rendered[0]!)).toEqual([layerKey(3), layerKey(5)]);
  });

  it('draws no slot for a tile whose source texture fails to load', async () => {
    const { tree } = render([[cell(0, 0, 0), cell(FAILED_SOURCE, 1, 0, 1)]], { zFinal: 3 });
    const slots = await slotsOnceMounted(tree, 1);

    expect(slots).toHaveLength(1);
  });

  it('draws a tile with its own CanvasItemMaterial with its blend mode', async () => {
    const { tree } = render([[cell(0, 0, 0), cell(0, 1, 0, 2)]]);
    const [base, additive] = await slotsOnceMounted(tree, 2);

    expect(base!.shader.code).not.toContain('blend_add');
    expect(additive!.shader.code).toContain('blend_add');
  });

  it("draws a tile with a material it cannot read with plain blending, not the layer's", async () => {
    const { tree } = render([[cell(0, 0, 0, 3)]], { material: ADD });
    const [shader] = await slotsOnceMounted(tree, 1);

    expect(shader!.shader.code).not.toContain('blend_add');
  });

  it("draws a tile with no material of its own with the layer's", async () => {
    const { tree } = render([[cell(0, 0, 0)]], { material: ADD });
    const [base] = await slotsOnceMounted(tree, 1);

    expect(base!.shader.code).toContain('blend_add');
  });

  it('draws a tile with an unshaded material of its own unshaded, which the canvas modulate leaves be', async () => {
    const { tree } = render([[cell(0, 0, 0), cell(0, 1, 0, 4)]]);
    const [shaded, unshaded] = await slotsOnceMounted(tree, 2);

    expect(shaded!.shader.code).not.toContain('unshaded');
    expect(unshaded!.shader.code).toContain('unshaded');
  });

  it("hands the slot each tile's modulate on its rect, apart from the tint of the layer", async () => {
    const { tree } = render([[cell(0, 0, 0, 5)]], { selfTint: { r: 0.5, g: 0.5, b: 0.5, a: 1 } });
    const [slot] = await slotsOnceMounted(tree, 1);
    const [command] = slot!.commands;

    expect(command!.kind === 'rect' && command!.modulate).toEqual({ r: 1, g: 0, b: 0, a: 1 });
    expect(slot!.finalModulate).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  });
});
