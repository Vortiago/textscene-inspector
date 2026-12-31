import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DrawableCell } from '../../resources/tileset/drawableCell';
import { tileTextureAt } from '../../resources/tileset/testing/tileTexture';
import { defaultTileData, type AtlasSourceModel, type TileGrid } from '../../resources/tileset/types';
import * as tileTypes from '../../resources/tileset/types';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import type { AtlasCell } from '../../resources/useTexture2D';
import { texture2DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import type { CanvasShaderCommand } from './canvasCommands';
import * as imagePixels from '../../resources/formats/image/imagePixels';
import { inThreadJobRunner } from '../../workers/resourceJobs';
import { TileShaderRun } from './TileShaderRun';
import { ErrorBoundary } from '@textscene/utils/ErrorBoundary';
import * as tileAnimation from '../../godot/scene/tileAnimation';
import type { AtlasPixels } from '../../resources/tileset/paddedAtlas';
import { canvasColorSpaceOf } from '../canvasColorSpace';
import { publishLiveTargets } from '../liveTargets';
import { createCanvasTarget } from '../offscreen/targets';
import { tilePlayback } from './tilePlayback.testkit';

/** What the mocked texture hook returns, set by each test and reset after it. */
const sampled = vi.hoisted(() => ({
  texture: null as THREE.Texture | null,
  missing: false,
  declaredSize: undefined as imagePixels.ImageSize | undefined,
  atlasCell: undefined as AtlasCell | undefined,
}));

vi.mock('../canvasItemTexture', () => ({
  useCanvasItemTextureSampledBy: () => ({
    texture: sampled.texture,
    textureOwner: sampled.texture ?? undefined,
    size: sampled.declaredSize ?? imagePixels.imageSize(sampled.texture?.image),
    hasNoImage: sampled.declaredSize && true,
    missing: sampled.missing,
    atlasCell: sampled.atlasCell,
    canvasTexture: null,
    sampler: { filter: 0, repeat: 0 },
  }),
}));

/** Written by the mocked slot on each render, cleared after each test. */
const slotCommands = vi.hoisted(() => ({
  last: null as readonly CanvasShaderCommand[] | null,
  texture: null as THREE.Texture | null,
  setCommands: vi.fn(),
}));

vi.mock('./CanvasShaderSlot', () => ({
  CanvasShaderSlot: ({
    commands,
    texture,
    drawRef,
  }: {
    commands: readonly CanvasShaderCommand[];
    texture: THREE.Texture;
    drawRef?: { current: { setCommands: typeof slotCommands.setCommands } | null };
  }) => {
    slotCommands.last = commands;
    slotCommands.texture = texture;
    if (drawRef) drawRef.current = { setCommands: slotCommands.setCommands };
    return <group name="slot" />;
  },
}));

const GRID: TileGrid = { shape: 0, layout: 0, offsetAxis: 0, tileSize: { x: 16, y: 16 } };
const TILE = { sizeInAtlas: { x: 1, y: 1 }, animation: null, alternatives: new Map() };
const SHADER: ShaderText = {
  code: 'shader_type canvas_item;\n',
  file: 'res://a.gdshader',
  parameters: {},
  textures: {},
};
const SOURCE: AtlasSourceModel = {
  texture: tileTextureAt('res://tiles.png'),
  margins: { x: 0, y: 0 },
  separation: { x: 0, y: 0 },
  textureRegionSize: { x: 16, y: 16 },
  usesTexturePadding: false,
  tiles: new Map([
    ['0:0', TILE],
    ['3:0', TILE],
  ]),
};
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

function cellAt(x: number, atlasX: number): DrawableCell {
  const tileData = defaultTileData();
  return {
    coords: { x, y: 0 },
    sourceId: 0,
    atlasCoords: { x: atlasX, y: 0 },
    alternativeId: 0,
    source: SOURCE,
    tile: TILE,
    tileData,
  };
}

function run(itemOrigin = { x: 0, y: 0 }, cells = [cellAt(0, 0)], source = SOURCE) {
  return ReactThreeTestRenderer.create(
    <TileShaderRun
      shader={SHADER}
      source={source}
      cells={cells}
      tileSet={{ ...GRID, usesUvClipping: false }}
      finalModulate={WHITE}
      sampler={{ filter: 0, repeat: 0 }}
      renderOrder={0}
      itemOrigin={itemOrigin}
    />
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  sampled.texture = null;
  sampled.declaredSize = undefined;
  sampled.missing = false;
  sampled.atlasCell = undefined;
  slotCommands.last = null;
  slotCommands.texture = null;
  slotCommands.setCommands.mockClear();
});

async function mountTimedRun(cells: DrawableCell[]) {
  const { Playback, steps, writeAt } = tilePlayback();
  const renderer = await ReactThreeTestRenderer.create(
    <Playback>
      <TileShaderRun
        shader={SHADER}
        source={cells[0]!.source}
        cells={cells}
        tileSet={{ ...GRID, usesUvClipping: true }}
        finalModulate={WHITE}
        sampler={{ filter: 0, repeat: 0 }}
        renderOrder={0}
        itemOrigin={{ x: 16, y: 0 }}
      />
    </Playback>
  );
  const at = (time: number) => {
    writeAt(time);
    return slotCommands.last!;
  };
  return { at, steps, renderer };
}

async function timedRun(cells: DrawableCell[]) {
  const run = await mountTimedRun(cells);
  await vi.waitFor(() => expect(slotCommands.last).not.toBeNull());
  return run;
}

function animatedCell(x: number, speed = 1): DrawableCell {
  const animation = { columns: 2, separation: { x: 0, y: 0 }, speed, mode: 0, durations: [1, 2, 0.5] };
  return { ...cellAt(x, 0), tile: { ...TILE, animation } };
}

describe('TileShaderRun at shader TIME', () => {
  it('keeps each frame relative to the quadrant without applying its origin twice', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const { at, renderer } = await timedRun([animatedCell(1)]);
    const slot = renderer.scene.findByProps({ name: 'slot' }).instance as THREE.Object3D;
    for (const time of [0, 1, 3.2]) {
      const [command] = at(time);
      if (command?.kind !== 'rect') throw new Error(`expected a tile rect, got ${command?.kind}`);
      const { x, w } = command.region.rect;
      expect(slot.getWorldPosition(new THREE.Vector3()).x + x + w / 2).toBeCloseTo(8);
    }
    await renderer.unmount();
  });

  it('registers no animation writer for a static run', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const { steps, renderer } = await timedRun([cellAt(0, 0)]);
    expect(steps.recordWriters.size).toBe(0);
    await renderer.unmount();
  });

  it('selects the frame only once while the clock holds its value', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const { at, renderer } = await timedRun([animatedCell(0)]);
    const select = vi.spyOn(tileAnimation, 'tileFrameAt');
    at(2);
    at(2);
    expect(select).toHaveBeenCalledTimes(1);
    at(0);
    expect(select).toHaveBeenCalledTimes(2);
    await renderer.unmount();
  });

  it('selects once per shared animation and reuses the source across placed cells', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const cell = animatedCell(0);
    const cells = Array.from({ length: 64 }, (_, x) => ({ ...cell, coords: { x, y: 0 } }));
    const coords = vi.spyOn(tileTypes, 'atlasFrameCoords');
    const { at, renderer } = await timedRun(cells);
    expect(coords.mock.calls.length).toBeLessThanOrEqual(3);
    const select = vi.spyOn(tileAnimation, 'tileFrameAt');
    const [left, right] = at(1);
    if (left?.kind !== 'rect' || right?.kind !== 'rect') throw new Error('expected two rect commands');
    expect(left.region.source).toBe(right.region.source);
    expect(right.region.rect.x - left.region.rect.x).toBeCloseTo(16);
    expect(select).toHaveBeenCalledTimes(1);
    at(2);
    expect(select).toHaveBeenCalledTimes(2);
    expect(slotCommands.setCommands).toHaveBeenCalledTimes(1);
    await renderer.unmount();
  });

  it('keeps individual random offsets when cells share their frame regions', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const first = animatedCell(0);
    first.tile.animation!.mode = 1;
    const { at, renderer } = await timedRun([first, { ...first, coords: { x: 1, y: 0 } }]);
    const select = vi.spyOn(tileAnimation, 'tileFrameAt');
    at(0);
    expect(select).toHaveBeenCalledTimes(2);
    expect(select.mock.calls[0]![1]).not.toBe(select.mock.calls[1]![1]);
    await renderer.unmount();
  });

  it('waits for the first padded copy before preparing frames or registering a writer', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const cell = animatedCell(0);
    cell.source = { ...SOURCE, usesTexturePadding: true, tiles: new Map([['0:0', cell.tile]]) };
    const jobs = heldJobs();
    const coords = vi.spyOn(tileTypes, 'atlasFrameCoords');
    const { at, steps, renderer } = await mountTimedRun([cell]);
    await settle();
    expect(steps.recordWriters.size).toBe(0);
    expect(coords).not.toHaveBeenCalled();
    at(2);
    jobs.land();
    await settle();
    expect(steps.recordWriters.size).toBe(1);
    expect(at(2)[0]).toMatchObject({ region: { source: { x: 19, y: 1 } } });
    await renderer.unmount();
  });

  it('does not register a writer for an absent texture with a declared size', async () => {
    sampled.declaredSize = { width: 32, height: 32 };
    const { steps, renderer } = await mountTimedRun([animatedCell(0)]);
    expect(steps.recordWriters.size).toBe(0);
    await renderer.unmount();
  });

  it('swaps only changed commands and writes the same list once per change', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const { at, steps, renderer } = await timedRun([animatedCell(0), cellAt(1, 1), animatedCell(2, 2)]);
    const commands = at(0);
    const [first, fixed, last] = commands;
    expect(steps.recordWriters.size).toBe(1);
    expect(at(0.4)).toBe(commands);
    expect(slotCommands.setCommands).not.toHaveBeenCalled();
    at(0.5);
    expect(commands[0]).toBe(first);
    expect(commands[1]).toBe(fixed);
    expect(commands[2]).not.toBe(last);
    expect(slotCommands.setCommands.mock.calls[0]![0]).toBe(commands);
    at(0.5);
    at(0.75);
    expect(slotCommands.setCommands).toHaveBeenCalledTimes(1);
    at(3.2);
    expect(slotCommands.setCommands).toHaveBeenCalledTimes(2);
    expect(commands[0]).toMatchObject({ region: { source: { x: 0, y: 16 }, clipUv: true } });
    expect(commands[1]).toBe(fixed);
    at(3600);
    expect(commands[0]).toBe(first);
    expect(commands[2]).toBe(last);
    await renderer.unmount();
    expect(steps.recordWriters.size).toBe(0);
  });

  it('keeps the alternative, transform bits, origin and tint on each padded frame', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const cell = animatedCell(1);
    cell.source = { ...SOURCE, usesTexturePadding: true, tiles: new Map([['0:0', cell.tile]]) };
    cell.alternativeId = 0x4001;
    cell.tileData.flipH = true;
    cell.tileData.textureOrigin = { x: 3, y: 4 };
    cell.tileData.modulate = { r: 0.5, g: 1, b: 0.75, a: 0.25 };
    const { at, renderer } = await timedRun([cell]);
    const first = at(0)[0]!;
    if (first.kind !== 'rect') throw new Error(`expected a rect, got ${first.kind}`);
    expect(first.region.transpose).toBe(true);
    expect(first.region.rect.h).toBeLessThan(0);
    expect(first.region.rect.x).toBeCloseTo(-4);
    expect(first.region.rect.y).toBeCloseTo(-3);
    // The writer reuses the first command for the third frame.
    const opening = structuredClone(first.region);
    expect(at(1)[0]).toMatchObject({
      modulate: cell.tileData.modulate,
      region: { ...opening, source: { x: 19, y: 1, w: 16, h: 16 } },
    });
    expect(at(3)[0]).toMatchObject({
      modulate: cell.tileData.modulate,
      region: { ...opening, source: { x: 1, y: 19, w: 16, h: 16 } },
    });
    await renderer.unmount();
  });

  it('keeps the instance of an AtlasTexture frame outside its crop and restores it on a jump', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    sampled.atlasCell = {
      sheet: new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64),
      sheetSize: { width: 64, height: 64 },
      cell: { x: 8, y: 4, w: 32, h: 32 },
      region: { x: 16, y: 0, w: 12, h: 16 },
      filterClip: true,
    };
    const { at, renderer } = await timedRun([animatedCell(1)]);
    const commands = at(0);
    expect(commands).toHaveLength(1);
    const hidden = commands[0];
    expect(hidden).toMatchObject({ region: { rect: { w: 0, h: 0 }, source: { w: 0, h: 0 } } });
    expect(at(2)[0]).toMatchObject({ region: { source: { x: 24, y: 4, w: 12, h: 16 }, clipUv: true } });
    expect(at(3)[0]).toBe(hidden);
    expect(at(3.5)[0]).toBe(hidden);
    expect(slotCommands.setCommands).toHaveBeenCalledTimes(2);
    expect(at(1)).toBe(commands);
    expect(commands[0]).toMatchObject({ region: { source: { x: 24, y: 4, w: 12, h: 16 } } });
    await renderer.unmount();
  });

  it('drops an animated cell whose AtlasTexture crop hides every frame', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    sampled.atlasCell = {
      sheet: new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64),
      sheetSize: { width: 64, height: 64 },
      cell: { x: 0, y: 0, w: 32, h: 32 },
      region: { x: 40, y: 40, w: 8, h: 8 },
      filterClip: true,
    };
    const { at, renderer, steps } = await timedRun([animatedCell(1)]);
    expect(at(0)).toEqual([]);
    expect(steps.recordWriters.size).toBe(0);
    await renderer.unmount();
  });

  it('keeps the destination and tint of each cell when a shared frame is partly cropped', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    sampled.atlasCell = {
      sheet: new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64),
      sheetSize: { width: 64, height: 64 },
      cell: { x: 8, y: 4, w: 32, h: 32 },
      region: { x: 16, y: 0, w: 12, h: 16 },
      filterClip: true,
    };
    const base = animatedCell(1);
    const flipped = { ...cellAt(2, 0), tile: base.tile, alternativeId: 0x1000 };
    flipped.tileData.modulate.r = 0.25;
    const { at, renderer } = await timedRun([base, flipped]);
    const [left, right] = at(1);
    if (left?.kind !== 'rect' || right?.kind !== 'rect') throw new Error('expected two rect commands');
    expect(left.region.rect.x).toBeCloseTo(0);
    expect(right.region.rect.x).toBeCloseTo(20);
    expect(left.region.rect.w).toBeCloseTo(12);
    expect(right.region.rect.w).toBeCloseTo(-12);
    expect(right.modulate.r).toBe(0.25);
    expect(left.modulate.r).toBe(1);
    expect(at(3)[1]).toMatchObject({ region: { rect: { w: 0, h: 0 } } });
    expect(at(2)[1]).toMatchObject({ region: { rect: { x: expect.closeTo(20) } } });
    await renderer.unmount();
  });

  it('omits a clipped static cell without shifting the animated cell into its neighbour', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    sampled.atlasCell = {
      sheet: new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64),
      sheetSize: { width: 64, height: 64 },
      cell: { x: 8, y: 4, w: 32, h: 32 },
      region: { x: 16, y: 0, w: 16, h: 16 },
      filterClip: true,
    };
    const { at, renderer } = await timedRun([cellAt(0, 0), animatedCell(1), cellAt(2, 1)]);
    const commands = at(0);
    expect(commands).toHaveLength(2);
    expect(commands[0]).toMatchObject({ region: { rect: { w: 0, h: 0 } } });
    const fixed = commands[1];
    expect(at(1)[0]).toMatchObject({ region: { source: { x: 24, y: 4, w: 16, h: 16 } } });
    expect(commands[1]).toBe(fixed);
    await renderer.unmount();
  });

  it.each([Infinity, NaN])('keeps an invisible instance for %s speed', async (speed) => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 32 * 4), 32, 32);
    const { at, renderer } = await timedRun([animatedCell(0, speed)]);
    const hidden = at(0)[0];
    expect(hidden).toMatchObject({ region: { rect: { w: 0, h: 0 }, source: { w: 0, h: 0 } } });
    expect(at(2)[0]).toBe(hidden);
    await renderer.unmount();
  });
});

describe('TileShaderRun', () => {
  it('draws the slot for a source whose texture is here', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    const renderer = await run();

    expect(renderer.scene.findAll((node) => node.props.name === 'slot')).toHaveLength(1);
  });

  it('draws nothing for a texture that failed to load', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    sampled.missing = true;
    const renderer = await run();

    expect(renderer.scene.children).toHaveLength(0);
  });

  it('draws nothing while the texture is pending', async () => {
    const renderer = await run();

    expect(renderer.scene.children).toHaveLength(0);
  });

  it('places its cells from the origin of the item that draws them', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    const destOf = async (itemOrigin?: { x: number; y: number }) => {
      await run(itemOrigin);
      const command = slotCommands.last![0]!;
      if (command.kind !== 'rect') throw new Error(`expected a rect, got a ${command.kind}`);
      return command.region.rect;
    };
    const atLayer = await destOf();
    expect(await destOf({ x: 40, y: 24 })).toMatchObject({ x: atLayer.x - 40, y: atLayer.y - 24 });
  });

  it('gives the slot no rect for a cell past the texture grid', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    await run(undefined, [cellAt(0, 0), cellAt(1, 3)]);

    expect(slotCommands.last).toHaveLength(1);
  });

  it.each([true, false])(
    'places cells by the declared size while sampling the same RID, padding %s',
    async (usesTexturePadding) => {
      const source = { ...SOURCE, usesTexturePadding };
      const cells = [0, 1, 2, 3].map((index) => {
        const cell = cellAt(index, index % 2);
        return { ...cell, atlasCoords: { x: index % 2, y: Math.floor(index / 2) }, source };
      });
      const tileSet = { ...GRID, usesUvClipping: false };
      const draw = () => (
        <TileShaderRun
          shader={SHADER}
          source={source}
          cells={cells}
          tileSet={tileSet}
          finalModulate={WHITE}
          sampler={{ filter: 0, repeat: 0 }}
          renderOrder={0}
          itemOrigin={{ x: 0, y: 0 }}
        />
      );
      const jobs = vi.spyOn(inThreadJobRunner, 'run');
      sampled.texture = texture2DPlaceholder();
      sampled.declaredSize = { width: 32, height: 32 };
      const renderer = await ReactThreeTestRenderer.create(draw());
      expect(slotCommands.last).toHaveLength(4);
      expect(slotCommands.texture).toBe(sampled.texture);
      const offset = usesTexturePadding ? 19 : 16;
      expect(slotCommands.last![3]).toMatchObject({
        region: { source: { x: offset, y: offset, w: 16, h: 16 } },
      });
      sampled.declaredSize = { width: 16, height: 16 };
      await renderer.update(draw());
      expect(slotCommands.last).toHaveLength(1);
      expect(slotCommands.texture).toBe(sampled.texture);
      expect(jobs).not.toHaveBeenCalled();
      await renderer.unmount();
    }
  );

  it('samples a padded source it cannot read at its unpadded regions', async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    vi.spyOn(imagePixels, 'readImagePixels').mockReturnValue(undefined);
    await run(undefined, [cellAt(0, 1)], { ...SOURCE, usesTexturePadding: true });

    await vi.waitFor(() => expect(slotCommands.texture).toBe(sampled.texture));
    const command = slotCommands.last![0]!;
    expect(command.kind === 'rect' && command.region.source).toEqual({ x: 16, y: 0, w: 16, h: 16 });
  });

  it("draws an unpadded AtlasTexture's cells from its whole atlas, shifted by its region", async () => {
    sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    const sheet = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64);
    sampled.atlasCell = {
      sheet,
      sheetSize: { width: 64, height: 64 },
      cell: { x: 8, y: 4, w: 32, h: 16 },
      region: { x: 0, y: 0, w: 32, h: 16 },
      filterClip: false,
    };
    await run();

    const command = slotCommands.last![0]!;
    expect(slotCommands.texture).toBe(sheet);
    expect(command.kind === 'rect' && command.region.source).toEqual({ x: 8, y: 4, w: 16, h: 16 });
  });
});

type SourceKind = 'padded' | 'unpadded AtlasTexture' | 'plain atlas';
type CopyState =
  | 'first build pending'
  | 'unchanged after a re-parse'
  | 'another tile on the same grid'
  | 'cells moved by a re-parse'
  | 'texture swapped'
  | 'pixels unreadable'
  | 'build throws'
  | 'released mid-build'
  | 'aborted while still asked'
  | 'rebuilt at another image size'
  | 'target made transparent before its first render';
type Drawn =
  | 'nothing'
  | 'padded copy'
  | 'previous padded copy'
  | 'texture'
  | 'whole atlas'
  | 'error'
  | 'opaque stand-in'
  | 'transparent stand-in';

interface CopyStateRow {
  kind: SourceKind;
  state: CopyState;
  during: Drawn;
  after: Drawn;
  /** What Godot draws once the state settles. */
  godot: string;
}

const GODOT_PADS = 'the padded copy (tile_set.cpp:5612-5671)';
const GODOT_UNPADDED = 'the texture itself (tile_map_layer.cpp:2676-2690)';
const GODOT_ATLAS = 'the whole atlas (atlas_texture.cpp:180-224)';

/** Every state of the padded copy, for each kind of source a shaded tile run samples. */
const COPY_STATES: readonly CopyStateRow[] = [
  {
    kind: 'padded',
    state: 'first build pending',
    during: 'nothing',
    after: 'padded copy',
    godot: GODOT_PADS,
  },
  {
    kind: 'padded',
    state: 'unchanged after a re-parse',
    during: 'previous padded copy',
    after: 'previous padded copy',
    godot: GODOT_PADS,
  },
  {
    kind: 'padded',
    state: 'another tile on the same grid',
    during: 'nothing',
    after: 'padded copy',
    godot: GODOT_PADS,
  },
  {
    kind: 'padded',
    state: 'cells moved by a re-parse',
    during: 'nothing',
    after: 'padded copy',
    godot: GODOT_PADS,
  },
  { kind: 'padded', state: 'texture swapped', during: 'nothing', after: 'padded copy', godot: GODOT_PADS },
  { kind: 'padded', state: 'pixels unreadable', during: 'texture', after: 'texture', godot: GODOT_PADS },
  { kind: 'padded', state: 'build throws', during: 'nothing', after: 'error', godot: GODOT_PADS },
  { kind: 'padded', state: 'released mid-build', during: 'nothing', after: 'nothing', godot: 'nothing' },
  {
    kind: 'padded',
    state: 'aborted while still asked',
    during: 'nothing',
    after: 'padded copy',
    godot: GODOT_PADS,
  },
  {
    kind: 'padded',
    state: 'rebuilt at another image size',
    during: 'nothing',
    after: 'padded copy',
    godot: GODOT_PADS,
  },
  {
    kind: 'padded',
    state: 'target made transparent before its first render',
    during: 'opaque stand-in',
    after: 'transparent stand-in',
    godot: 'the padded cleared image (tile_set.cpp:5625, rendering_device.cpp:1949-1973)',
  },
  ...(
    ['first build pending', 'unchanged after a re-parse', 'pixels unreadable', 'build throws'] as const
  ).flatMap((state): CopyStateRow[] => [
    { kind: 'unpadded AtlasTexture', state, during: 'whole atlas', after: 'whole atlas', godot: GODOT_ATLAS },
    { kind: 'plain atlas', state, during: 'texture', after: 'texture', godot: GODOT_UNPADDED },
  ]),
  {
    kind: 'unpadded AtlasTexture',
    state: 'released mid-build',
    during: 'whole atlas',
    after: 'nothing',
    godot: 'nothing',
  },
  { kind: 'plain atlas', state: 'released mid-build', during: 'texture', after: 'nothing', godot: 'nothing' },
];

/** The padded-atlas jobs a test lands or fails one at a time, oldest first. */
function heldJobs() {
  const held: { resolve: (padded: AtlasPixels) => void; reject: (error: Error) => void }[] = [];
  vi.spyOn(inThreadJobRunner, 'run').mockImplementation(
    () => new Promise((resolve, reject) => held.push({ resolve, reject })) as never
  );
  return {
    land: () => held.shift()?.resolve({ data: new Uint8Array(36 * 18 * 4), width: 36, height: 18 }),
    fail: () => held.shift()?.reject(new Error('expected the padded-atlas job to fail')),
    abort: () => held.shift()?.reject(new DOMException('The worker job was aborted', 'AbortError')),
  };
}

/** Lets each effect, job and microtask the last step started run out. */
const settle = () => ReactThreeTestRenderer.act(() => new Promise((done) => setTimeout(done)));

function shadedRun(source: AtlasSourceModel) {
  return (
    <ErrorBoundary fallback={() => <group name="error" />}>
      <TileShaderRun
        shader={SHADER}
        source={source}
        cells={[cellAt(0, 0)]}
        tileSet={{ ...GRID, usesUvClipping: false }}
        finalModulate={WHITE}
        sampler={{ filter: 0, repeat: 0 }}
        renderOrder={0}
        itemOrigin={{ x: 0, y: 0 }}
      />
    </ErrorBoundary>
  );
}

function drawnIn(
  renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>,
  previous?: THREE.Texture
): Drawn {
  const named = (name: string) => renderer.scene.findAll((node) => node.props.name === name).length > 0;
  if (named('error')) return 'error';
  if (!named('slot')) return 'nothing';
  const { image } = slotCommands.texture ?? {};
  if (slotCommands.texture?.name.endsWith('::unrendered'))
    return (image as { data: Uint8Array }).data[3] === 0 ? 'transparent stand-in' : 'opaque stand-in';
  if (slotCommands.texture === sampled.atlasCell?.sheet) return 'whole atlas';
  if (slotCommands.texture === sampled.texture) return 'texture';
  return slotCommands.texture === previous ? 'previous padded copy' : 'padded copy';
}

/** An unrendered SubViewport target turns transparent: a run pads its cleared image anew. */
async function drawnAcrossTransparency(): Promise<[Drawn, Drawn]> {
  const target = createCanvasTarget(32, 16, 'SubViewport', canvasColorSpaceOf(false));
  sampled.texture = target.texture;
  const withdrawOpaque = publishLiveTargets([target.texture], null, false);
  const padded = { ...SOURCE, usesTexturePadding: true };
  const renderer = await ReactThreeTestRenderer.create(shadedRun(padded));
  await settle();
  const during = drawnIn(renderer);
  withdrawOpaque();
  const withdrawTransparent = publishLiveTargets([target.texture], null, true);
  // A second run of the same source mounts while the first still holds its stand-in.
  const second = await ReactThreeTestRenderer.create(shadedRun(padded));
  await settle();
  const after = drawnIn(second);
  await second.unmount();
  await renderer.unmount();
  withdrawTransparent();
  return [during, after];
}

/** Drives `state` and gives what the run draws while it holds and once it settles. */
async function drawnAcross(kind: SourceKind, state: CopyState): Promise<[Drawn, Drawn]> {
  if (state === 'target made transparent before its first render') return drawnAcrossTransparency();
  sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
  if (kind === 'unpadded AtlasTexture') {
    const sheet = new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64);
    const cell = { x: 8, y: 4, w: 32, h: 16 };
    sampled.atlasCell = {
      sheet,
      sheetSize: { width: 64, height: 64 },
      cell,
      region: cell,
      filterClip: false,
    };
  }
  if (state === 'pixels unreadable') vi.spyOn(imagePixels, 'readImagePixels').mockReturnValue(undefined);
  const jobs = heldJobs();
  const source = { ...SOURCE, usesTexturePadding: kind === 'padded' };
  const renderer = await ReactThreeTestRenderer.create(shadedRun(source));
  await settle();
  if (
    state === 'unchanged after a re-parse' ||
    state === 'another tile on the same grid' ||
    state === 'cells moved by a re-parse' ||
    state === 'texture swapped' ||
    state === 'rebuilt at another image size'
  ) {
    jobs.land();
    await settle();
    const previous = slotCommands.texture ?? undefined;
    if (state === 'texture swapped')
      sampled.texture = new THREE.DataTexture(new Uint8Array(32 * 16 * 4), 32, 16);
    if (state === 'rebuilt at another image size') {
      sampled.texture.image = { data: new Uint8Array(64 * 16 * 4), width: 64, height: 16 };
      sampled.texture.needsUpdate = true;
    }
    const updated = { ...source, tiles: new Map(source.tiles) };
    if (state === 'cells moved by a re-parse') updated.margins = { x: 1, y: 0 };
    if (state === 'another tile on the same grid') updated.tiles.set('1:0', TILE);
    await renderer.update(shadedRun(updated));
    await settle();
    const during = drawnIn(renderer, previous);
    jobs.land();
    await settle();
    return [during, drawnIn(renderer, previous)];
  }
  const during = drawnIn(renderer);
  if (state === 'released mid-build') await renderer.unmount();
  if (state === 'build throws') jobs.fail();
  if (state === 'aborted while still asked') {
    jobs.abort();
    // The rejoined build waits a task before it asks for its job.
    await settle();
    await settle();
  }
  if (state !== 'build throws') jobs.land();
  await settle();
  return [during, drawnIn(renderer)];
}

describe('TileShaderRun across the states of its padded copy', () => {
  it.each(COPY_STATES)('$kind, $state: $during, then $after; Godot draws $godot', async (row) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    expect(await drawnAcross(row.kind, row.state)).toEqual([row.during, row.after]);
  });
});
