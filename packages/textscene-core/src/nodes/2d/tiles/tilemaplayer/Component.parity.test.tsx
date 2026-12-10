import { seedAtlasTexture } from '../../../../r3f/testing/seedAtlasTexture';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { mountedSlots, settleSlots } from '../../../../r3f/canvasShader/slotProps.testkit';
import type { ReactElement } from 'react';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseTileMapLayer } from './parser';
import { TileMapLayer } from './Component';
import { parseTresFile } from '../../../../parser/parsedResource';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import type { TscnExternalResource, TscnInternalResource, TscnNode } from '../../../../parser/types';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const heading = { type: 'node', attributes: { type: 'TileMapLayer', name: 'Layer0' } };
const TEX = 'res://tiles.png';
const TEX2 = 'res://tiles2.png';

const externals: TscnExternalResource[] = [
  { id: '2', type: 'Texture2D', path: TEX },
  { id: '3', type: 'Texture2D', path: TEX2 },
];
const internals: TscnInternalResource[] = [
  {
    id: 'atlas1',
    type: 'TileSetAtlasSource',
    data: { texture: 'ExtResource("2")', texture_region_size: 'Vector2i(16, 16)', '0:0/0': '0' },
  },
  {
    id: 'atlas2',
    type: 'TileSetAtlasSource',
    data: { texture: 'ExtResource("3")', texture_region_size: 'Vector2i(16, 16)', '0:0/0': '0' },
  },
  {
    id: 'ts',
    type: 'TileSet',
    data: { 'sources/0': 'SubResource("atlas1")', 'sources/1': 'SubResource("atlas2")' },
  },
];

// header(0,0) + one cell at (0,0), source 0, atlas (0,0), alternative 0.
const ONE_CELL = 'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)';

function makeNode(raw: Record<string, string> = {}): TscnNode {
  return {
    rawProperties: {},
    name: 'Layer0',
    type: 'TileMapLayer',
    children: [],
    properties: parseTileMapLayer(heading, {
      tile_set: 'SubResource("ts")',
      tile_map_data: ONE_CELL,
      ...raw,
    }),
  };
}

type Rendered = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const rendered: Rendered[] = [];

// A slot that mounts late must not record into the next test.
afterEach(async () => {
  await Promise.all(rendered.splice(0).map((renderer) => renderer.unmount()));
});

async function mount(tree: ReactElement): Promise<Rendered> {
  const renderer = await ReactThreeTestRenderer.create(tree);
  rendered.push(renderer);
  await settleSlots();
  return renderer;
}

/** The rect commands of every mounted slot, in draw order. */
const drawnRects = () =>
  mountedSlots().flatMap((slot) =>
    slot.commands.flatMap((command) => (command.kind === 'rect' ? [command.region] : []))
  );

async function render(node: TscnNode, options: { missingTextures?: string[]; child?: boolean } = {}) {
  const fake = createFakeResourceLoader();
  for (const path of [TEX, TEX2]) {
    seedAtlasTexture(fake, path, options.missingTextures?.includes(path) ? null : 32);
  }
  return mount(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={internals} externalResources={externals}>
        <TileMapLayer node={node}>
          {options.child ? (
            <mesh name="scene-child">
              <planeGeometry />
              <meshBasicMaterial />
            </mesh>
          ) : null}
        </TileMapLayer>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

/** The first rect drawn, in the layer's pixels: the run sits at its item origin. */
function drawnCorner(renderer: Rendered): { x: number; y: number } {
  const { rect } = drawnRects()[0]!;
  const root = renderer.scene.instance as THREE.Object3D;
  const origin = new THREE.Vector3();
  root.traverse((object) => {
    if (object.type === 'Object3D' && (object.position.x !== 0 || object.position.y !== 0))
      origin.copy(object.position);
  });
  return { x: rect.x + origin.x, y: rect.y - origin.y };
}

/** The tile slots once `count` of them mount, which wait on their atlas textures. */
async function slotsOnceMounted(count: number) {
  await vi.waitFor(() => expect(mountedSlots()).toHaveLength(count));
  return mountedSlots();
}

/** A layer of one cell on a TileSet of a non-square grid, whose atlas is the first source. */
async function renderOnGrid(tileSetData: Record<string, string>): Promise<Rendered> {
  const gridInternals: TscnInternalResource[] = [
    internals[0]!,
    { id: 'ts', type: 'TileSet', data: { ...tileSetData, 'sources/0': 'SubResource("atlas1")' } },
  ];
  // header + cell (1, 0).
  const node = makeNode({ tile_map_data: 'PackedByteArray(0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)' });
  const fake = createFakeResourceLoader();
  seedAtlasTexture(fake, TEX, 32);
  const renderer = await mount(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={gridInternals} externalResources={externals}>
        <TileMapLayer node={node} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await slotsOnceMounted(1);
  return renderer;
}

describe('TileMapLayer render parity', () => {
  it('hands the slot the rect of the cell and the region of the atlas it samples', async () => {
    const renderer = await render(makeNode());
    await slotsOnceMounted(1);

    // Cell (0, 0) on the 16 px default grid, region (0, 0, 16, 16) of the 32 x 32 atlas.
    expect(drawnCorner(renderer).x).toBeCloseTo(0, 3);
    expect(drawnCorner(renderer).y).toBeCloseTo(0, 3);
    expect(drawnRects()[0]!.rect.w).toBeCloseTo(16, 3);
    expect(drawnRects()[0]!.source).toEqual({ x: 0, y: 0, w: 16, h: 16 });
  });

  it('tints the slot with the modulate of the layer, in sRGB', async () => {
    await render(makeNode({ modulate: 'Color(0.5, 0.5, 0.5, 1)' }));
    const [slot] = await slotsOnceMounted(1);

    expect(slot!.finalModulate).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  });

  it('draws each run of one atlas source in its own slot, later runs drawing later', async () => {
    // header + cell (0,0) from source 0 + cell (1,0) from source 1.
    const twoSources =
      'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0)';
    await render(makeNode({ tile_map_data: twoSources }));
    const [first, second] = await slotsOnceMounted(2);

    expect(first!.texture).not.toBe(second!.texture);
    expect(second!.firstOrder).toBeGreaterThan(first!.firstOrder);
  });

  it('keeps 100 cells of one source in a single slot', async () => {
    const bytes: number[] = [0, 0];
    for (let i = 0; i < 100; i++) {
      bytes.push(i % 10, 0, Math.floor(i / 10), 0, 0, 0, 0, 0, 0, 0, 0, 0);
    }
    await render(makeNode({ tile_map_data: `PackedByteArray(${bytes.join(', ')})` }));
    const [slot] = await slotsOnceMounted(1);

    expect(slot!.commands).toHaveLength(100);
  });

  it('draws no tiles when the layer is disabled', async () => {
    await render(makeNode({ enabled: 'false' }));

    expect(mountedSlots()).toHaveLength(0);
  });

  it('keeps the commands stable across an unrelated re-render and replaces them on a data change', async () => {
    const fake = createFakeResourceLoader();
    seedAtlasTexture(fake, TEX, 32);
    seedAtlasTexture(fake, TEX2, 32);
    const node = makeNode({});
    const tree = (n: TscnNode) => (
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={internals} externalResources={externals}>
          <TileMapLayer node={n} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    const r = await mount(tree(node));
    const [before] = await slotsOnceMounted(1);
    const { commands } = before!;

    await r.update(tree(node));
    expect(mountedSlots()[0]!.commands).toBe(commands);

    await r.update(
      tree(makeNode({ tile_map_data: 'PackedByteArray(0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)' }))
    );
    expect(mountedSlots()[0]!.commands).not.toBe(commands);
  });

  it('honours the TileSet grid: an isometric DIAMOND_DOWN cell lands on its map_to_local center', async () => {
    const renderer = await renderOnGrid({
      tile_shape: '1',
      tile_layout: '5',
      tile_size: 'Vector2i(128, 64)',
    });

    // Cell (1, 0) maps to the local centre (128, 64): a 16 x 16 region there has its corner at (120, 56).
    expect(drawnCorner(renderer).x).toBeCloseTo(120, 3);
    expect(drawnCorner(renderer).y).toBeCloseTo(56, 3);
  });

  it('honours a HEXAGON grid: a vertical-axis STACKED cell lands on its map_to_local center', async () => {
    const renderer = await renderOnGrid({
      tile_shape: '3',
      tile_offset_axis: '1',
      tile_layout: '0',
      tile_size: 'Vector2i(110, 94)',
    });

    // Vertical STACKED, odd column: y += 0.5 and x *= 0.75, so cell (1, 0) centres on (137.5, 94).
    expect(drawnCorner(renderer).x).toBeCloseTo(129.5, 3);
    expect(drawnCorner(renderer).y).toBeCloseTo(86, 3);
  });
});

describe('TileMapLayer with an ExtResource .tres TileSet', () => {
  const TRES_PATH = 'res://tileset.tres';
  const TILESET_TRES = `[gd_resource type="TileSet" format=3]

[ext_resource type="Texture2D" path="${TEX}" id="1"]

[sub_resource type="TileSetAtlasSource" id="Atlas_a"]
texture = ExtResource("1")
texture_region_size = Vector2i(16, 16)
0:0/0 = 0

[resource]
tile_size = Vector2i(16, 16)
sources/0 = SubResource("Atlas_a")
`;
  const tresExternals: TscnExternalResource[] = [
    ...externals,
    { id: 'ts_ext', type: 'TileSet', path: TRES_PATH },
  ];

  function tresNode(): TscnNode {
    return {
      rawProperties: {},
      name: 'Layer0',
      type: 'TileMapLayer',
      children: [],
      properties: parseTileMapLayer(heading, {
        tile_set: 'ExtResource("ts_ext")',
        tile_map_data: ONE_CELL,
      }),
    };
  }

  function renderTres(fake: ReturnType<typeof createFakeResourceLoader>) {
    seedAtlasTexture(fake, TEX, 32);
    return mount(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={tresExternals}>
          <TileMapLayer node={tresNode()} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
  }

  it('renders tiles when the .tres is already loaded', async () => {
    const fake = createFakeResourceLoader();
    fake.resources.seed(TRES_PATH, parseTresFile(TILESET_TRES));
    await renderTres(fake);
    await slotsOnceMounted(1);
  });

  it('renders nothing while pending, then tiles on late arrival', async () => {
    const fake = createFakeResourceLoader();
    await renderTres(fake);
    expect(mountedSlots()).toHaveLength(0); // pending: no flash

    await ReactThreeTestRenderer.act(async () => {
      fake.resources._resolve(TRES_PATH, parseTresFile(TILESET_TRES));
    });
    await slotsOnceMounted(1);
  });

  it('degrades to the transform-only group when the .tres fails to load', async () => {
    const fake = createFakeResourceLoader();
    fake.resources.seed(TRES_PATH, null); // sentinel miss → unavailable
    await renderTres(fake);
    expect(mountedSlots()).toHaveLength(0);
  });

  it('degrades immediately for a TileSet path no resource file has, instead of hanging pending', async () => {
    // No processor parses such a path, so requesting it would park the load in flight
    // with no resolution.
    const fake = createFakeResourceLoader();
    const requested: string[] = [];
    fake.resources.setRequestImpl((path) => requested.push(path));
    seedAtlasTexture(fake, TEX, 32);
    const node: TscnNode = {
      rawProperties: {},
      name: 'Layer0',
      type: 'TileMapLayer',
      children: [],
      properties: parseTileMapLayer(heading, {
        tile_set: 'ExtResource("ts_bin")',
        tile_map_data: ONE_CELL,
      }),
    };
    const r = await mount(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: 'ts_bin', type: 'TileSet', path: 'res://tiles.png' }]}
        >
          <TileMapLayer node={node}>
            <mesh name="scene-child">
              <planeGeometry />
              <meshBasicMaterial />
            </mesh>
          </TileMapLayer>
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    expect(r.scene.findByProps({ name: 'scene-child' })).toBeDefined();
    expect(mountedSlots()).toHaveLength(0);
    expect(requested).not.toContain('res://tiles.png'); // never parked in-flight
  });
});

describe('TileMapLayer degradation (ADR-0008)', () => {
  it('undecodable tile data → transform-only group; children render, no tiles, no placeholder', async () => {
    const r = await render(makeNode({ tile_map_data: 'PackedByteArray(0, 0, 1)' }), {
      child: true,
    });
    expect(r.scene.findByProps({ name: 'scene-child' })).toBeDefined();
    expect(mountedSlots()).toHaveLength(0);
  });

  it('unresolvable tile_set reference → same transform-only degradation', async () => {
    const r = await render(makeNode({ tile_set: 'SubResource("nope")' }), { child: true });
    expect(r.scene.findByProps({ name: 'scene-child' })).toBeDefined();
    expect(mountedSlots()).toHaveLength(0);
  });

  it('a missing texture degrades only its atlas source: no tile there, other sources render', async () => {
    // Cells from source 0 (texture missing) and source 1 (texture present).
    const twoSources =
      'PackedByteArray(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0)';
    await render(makeNode({ tile_map_data: twoSources }), { missingTextures: [TEX] });
    await slotsOnceMounted(1);
    expect(mountedSlots()[0]!.texture).not.toBeNull();
  });
});
