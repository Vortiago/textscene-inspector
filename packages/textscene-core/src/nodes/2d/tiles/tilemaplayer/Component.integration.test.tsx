import { seedAtlasTexture } from '../../../../r3f/testing/seedAtlasTexture';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { TscnParser } from '../../../../parser/TscnParser';
import { parseTresFile } from '../../../../parser/parsedResource';
import { tileSetInFile } from '../../../../resources/tileset/testing/readTileSet';
import { mapToLocalPx } from '../../../../resources/tileset/tilePlacement';
import { NodeDispatcher } from '../../../../r3f/NodeDispatcher';
import { SceneStack } from '../../../../r3f/testing/SceneStack';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { mountedSlots, settleSlots } from '../../../../r3f/canvasShader/slotProps.testkit';
import { findByType } from './findByType.testkit';
import { quadrantCanvasItems } from '../../../../resources/tileset/tileCanvasItems';
import { layerQuadrants } from '../../../../resources/tileset/renderingQuadrants';
import { CanvasLighting2DContext, INERT_CANVAS_LIGHTING } from '../../../../r3f/lighting2d/lightPassContext';
// A y-sorted layer draws its rows through the registry's y-sort group.
import './index.r3f';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import type { CappedItem } from '../../../../r3f/lighting2d/itemLightCap';
import type { TileMapLayerProperties } from './types';
import { referenceKey } from '../../../../resources/reading';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TILESET_PATH = 'res://tileset.tres';

const here = dirname(fileURLToPath(import.meta.url));
const isoRoot = resolve(here, '../../../../../../../scenes/isometric');
const dungeonContent = readFileSync(resolve(isoRoot, 'dungeon.tscn'), 'utf8');
const tilesetContent = readFileSync(resolve(isoRoot, 'tileset/tileset.tres'), 'utf8');

describe('isometric dungeon integration', () => {
  const scene = new TscnParser().parse(dungeonContent);
  const layers = findByType(scene.nodes, 'TileMapLayer');

  it('parses the dungeon: four TileMapLayer nodes with decoded cells', () => {
    expect(layers).toHaveLength(4);
    for (const layer of layers) {
      const props = layer.properties as TileMapLayerProperties;
      expect(props.cells).not.toBeNull();
      expect(props.cells!.length).toBeGreaterThan(0);
    }
  });

  it('resolves the real tileset.tres: 5 atlas sources, ISOMETRIC DIAMOND_DOWN 128×64', () => {
    const model = tileSetInFile(parseTresFile(tilesetContent), TILESET_PATH);
    expect(model).not.toBeNull();
    expect(model!.shape).toBe(1);
    expect(model!.layout).toBe(5);
    expect(model!.tileSize).toEqual({ x: 128, y: 64 });
    expect(model!.sources.size).toBe(5);
    for (const source of model!.sources.values()) {
      expect(referenceKey(source.texture!)).toBe('res://tileset/isotiles.png');
    }
  });

  it('decodes the floor layer and places its first cells at hand-computed centers', () => {
    const floor = layers.find((l) => l.name === 'Layer0')!;
    const cells = (floor.properties as TileMapLayerProperties).cells!;
    expect(cells[0]).toEqual({
      coords: { x: 11, y: -14 },
      sourceId: 0,
      atlasCoords: { x: 0, y: 0 },
      alternativeId: 0,
    });

    const model = tileSetInFile(parseTresFile(tilesetContent), TILESET_PATH)!;
    // DIAMOND_DOWN: x=(11−(−14))/2+0.5 ⇒ 13·128 = 1664; y=((−14+11)·0.5)+0.5 ⇒ −1·64 = −64.
    expect(mapToLocalPx(model, { x: 11, y: -14 })).toEqual({ x: 1664, y: -64 });
    // Second cell (12, −14): x = 13.5·128 = 1728; y = −0.5·64 = −32.
    expect(cells[1]!.coords).toEqual({ x: 12, y: -14 });
    expect(mapToLocalPx(model, { x: 12, y: -14 })).toEqual({ x: 1728, y: -32 });
  });

  /** Mounts `layer` through the dispatcher, which mounts the sort of a y-sorted layer, against the real tileset, lit by a pass that spies on its capped items. */
  async function renderLayer(layer: (typeof layers)[number]) {
    const fake = createFakeResourceLoader();
    fake.resources.seed('res://tileset/tileset.tres', parseTresFile(tilesetContent));
    seedAtlasTexture(fake, 'res://tileset/isotiles.png', 1024);
    const registerCappedItem = vi.fn((_item: CappedItem) => () => {});

    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack workspace="2d" loader={fake.loader} scene={scene}>
        <CanvasLighting2DContext.Provider value={{ ...INERT_CANVAS_LIGHTING, registerCappedItem }}>
          <NodeDispatcher nodes={[layer]} />
        </CanvasLighting2DContext.Provider>
      </SceneStack>
    );
    await settleLoads();
    await settleSlots();
    return { renderer, registerCappedItem };
  }

  /** Layer0's rendering quadrants: it is y-sorted, so one per tile row (`tile_map_layer.cpp:546-548`). */
  function floorQuadrants() {
    const floor = layers.find((l) => l.name === 'Layer0')!;
    const props = floor.properties as TileMapLayerProperties;
    const model = tileSetInFile(parseTresFile(tilesetContent), TILESET_PATH)!;
    const quadrants = layerQuadrants(props.cells!, model, {
      ySortEnabled: props.y_sort_enabled,
      ySortOrigin: props.y_sort_origin,
      quadrantSize: props.rendering_quadrant_size,
    });
    return { floor, props, quadrants };
  }

  it('draws a dungeon layer end-to-end: one slot per source run of each quadrant', async () => {
    const { floor, props, quadrants } = floorQuadrants();
    const batches = quadrants
      .flatMap(({ cells }) => quadrantCanvasItems(cells))
      .reduce((sum, item) => sum + item.runs.length, 0);

    await renderLayer(floor);

    await vi.waitFor(() => expect(mountedSlots()).toHaveLength(batches), { timeout: 20_000 });
    const rects = mountedSlots().reduce((sum, slot) => sum + slot.commands.length, 0);
    expect(rects).toBe(props.cells!.length);
  }, 30_000);

  it('declares each rendering quadrant of the floor as a lit item of its own', async () => {
    const { floor, quadrants } = floorQuadrants();
    expect(quadrants.length).toBeGreaterThan(1);

    const { registerCappedItem } = await renderLayer(floor);

    expect(registerCappedItem).toHaveBeenCalledTimes(quadrants.length);
  });
});
