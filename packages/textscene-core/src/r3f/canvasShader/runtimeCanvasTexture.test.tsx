import { act, renderHook, waitFor } from '@testing-library/react';
import * as THREE from 'three';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as imagePixels from '../../resources/formats/image/imagePixels';
import { nodeReference } from '../../resources/reading/scopedReference';
import { sceneTables } from '../../resources/reading/reading.testkit';
import { AnimatedTextureContext } from '../../resources/textures/animatedtexture/context';
import { AnimatedTextureFrameSources } from '../../resources/textures/animatedtexture/FrameSources';
import { AnimatedTexturePlayers } from '../../resources/textures/animatedtexture/players';
import { resetProceduralTextures } from '../../resources/textures/proceduralBuilds';
import { texture2DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import type { AtlasSourceModel } from '../../resources/tileset/types';
import { inThreadJobRunner, type ResourceJobs } from '../../workers/resourceJobs';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { viewWrapper } from '../../resources/testing/pendingProbe';
import { useCanvasItemTextureSampledBy } from '../canvasItemTexture';
import { useRuntimeCanvasTexture } from './runtimeCanvasTexture';

const LAYER_SAMPLER = { filter: 0, repeat: 0 };
const TILE = { sizeInAtlas: { x: 1, y: 1 }, animation: null, alternatives: new Map() };
const TWO_FRAMES = { columns: 0, separation: { x: 0, y: 0 }, speed: 1, mode: 0, durations: [1, 2] };
/** Two 2 px tiles at x 1 and x 4 of an 8 x 4 image, which pad to an 8 x 4 atlas. */
const GAPPED: Omit<AtlasSourceModel, 'texture'> = {
  margins: { x: 1, y: 1 },
  separation: { x: 1, y: 1 },
  textureRegionSize: { x: 2, y: 2 },
  usesTexturePadding: true,
  tiles: new Map([
    ['0:0', TILE],
    ['1:0', TILE],
  ]),
};

/** Black left of the middle column, red from it on. */
const bands = (id: string, width: number, height: number) => `
[sub_resource type="Gradient" id="G_${id}"]
interpolation_mode = 1
offsets = PackedFloat32Array(0, 0.5)
colors = PackedColorArray(0, 0, 0, 1, 1, 0, 0, 1)

[sub_resource type="GradientTexture2D" id="${id}"]
gradient = SubResource("G_${id}")
width = ${width}
height = ${height}
`;

const canvasTexture = (maps: string) => `
[sub_resource type="CanvasTexture" id="canvas"]
texture_filter = 1
diffuse_texture = SubResource("diffuse")
${maps}
`;

const NORMAL_MAP = 'normal_texture = SubResource("normal")';
const BOTH_MAPS = 'normal_texture = SubResource("normal")\nspecular_texture = SubResource("specular")';
const MAPPED = [
  bands('diffuse', 8, 4),
  bands('normal', 8, 4),
  bands('specular', 10, 4),
  canvasTexture(BOTH_MAPS),
].join('');

function sourceOf(text: string, overrides: Partial<AtlasSourceModel> = {}, id = 'canvas'): AtlasSourceModel {
  const texture = nodeReference(`SubResource("${id}")`, sceneTables(text));
  return { ...GAPPED, texture, ...overrides };
}

function mount(source: AtlasSourceModel, wrapper?: (props: { children: ReactNode }) => ReactNode) {
  return renderHook(
    (props: AtlasSourceModel) => {
      const drawn = useCanvasItemTextureSampledBy(LAYER_SAMPLER, props.texture, {
        readsImage: props.usesTexturePadding,
      });
      return { drawn, runtime: useRuntimeCanvasTexture(drawn, props, LAYER_SAMPLER) };
    },
    { initialProps: source, wrapper }
  );
}

async function settled(source: AtlasSourceModel) {
  const { result } = mount(source);
  await waitFor(() => expect(result.current.runtime).not.toBeNull());
  return { drawn: result.current.drawn, ...result.current.runtime! };
}

/** The red channel of the first tile row, the padding texels included. */
function redRow(texture: THREE.Texture | null | undefined): number[] {
  const { data, width } = (texture as THREE.DataTexture).image;
  return Array.from({ length: width }, (_, x) => data![(width + x) * 4]!);
}

/** The jobs of one kind that a test lands one at a time, oldest first. */
function heldJobs(
  kind: 'padded-atlas' | 'noise-texture-2d',
  runner: Pick<ResourceJobs, 'run'> = inThreadJobRunner
) {
  const held: (() => Promise<unknown>)[] = [];
  const run = runner.run.bind(runner);
  vi.spyOn(runner, 'run').mockImplementation(((...call: Parameters<typeof run>) =>
    call[0] === kind
      ? new Promise((resolve) =>
          held.push(() => {
            const built = run(...call);
            resolve(built);
            return built;
          })
        )
      : run(...call)) as never);
  return held;
}

/** A landed copy reaches the hook some microtasks later, all of them before the next task. */
const nextTask = () => new Promise((resume) => setTimeout(resume));

afterEach(() => {
  vi.restoreAllMocks();
  resetProceduralTextures();
});

describe('useRuntimeCanvasTexture', () => {
  it('pads the normal and the specular map as it pads the diffuse (tile_set.cpp:5693-5716)', async () => {
    const { texture, canvasTexture } = await settled(sourceOf(MAPPED));

    expect(redRow(texture)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
    expect(redRow(canvasTexture?.paddedMaps?.normal)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
    expect(redRow(canvasTexture?.paddedMaps?.specular)).toEqual([0, 0, 0, 0, 0, 0, 255, 255]);
  });

  it('replaces all three copies when a tile gains a second frame on the same grid', async () => {
    const { result, rerender } = mount(sourceOf(MAPPED, { tiles: new Map([['0:0', TILE]]) }));
    await waitFor(() => expect(result.current.runtime).not.toBeNull());
    expect(redRow(result.current.runtime!.texture)).toEqual(Array(8).fill(0));
    const held = heldJobs('padded-atlas');
    const tiles = new Map([['0:0', { ...TILE, animation: TWO_FRAMES }]]);

    rerender(sourceOf(MAPPED, { tiles }));
    await waitFor(() => expect(held).toHaveLength(3));
    expect(result.current.runtime).toBeNull();
    await act(async () => {
      await Promise.all(held.map((build) => build()));
      await nextTask();
    });

    const { texture, canvasTexture } = result.current.runtime!;
    expect(redRow(texture)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
    expect(redRow(canvasTexture?.paddedMaps?.normal)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
    expect(redRow(canvasTexture?.paddedMaps?.specular)).toEqual([0, 0, 0, 0, 0, 0, 255, 255]);
  });

  it.each([
    ['diffuse', [1, 2, 0]],
    ['normal', [0, 2, 1]],
    ['specular', [0, 1, 2]],
  ])('gives nothing until the copy of the %s, the last one, is built', async (_, order) => {
    const held = heldJobs('padded-atlas');
    const { result } = mount(sourceOf(MAPPED));
    await waitFor(() => expect(held).toHaveLength(3));
    for (const copy of order) {
      expect(result.current.runtime).toBeNull();
      await act(async () => {
        await held[copy]!();
        await nextTask();
      });
    }

    await waitFor(() => expect(result.current.runtime).not.toBeNull());
  });

  it.each([
    ['smaller', 4, 2, [0, 0, 255, 255, 0, 0, 0, 0]],
    ['larger', 10, 8, [0, 0, 0, 0, 0, 0, 255, 255]],
  ])('places a %s map on the grid of the diffuse', async (_, width, height, row) => {
    const text = [bands('diffuse', 8, 4), bands('normal', width, height), canvasTexture(NORMAL_MAP)].join('');
    const { texture, canvasTexture: bound } = await settled(sourceOf(text));

    const normal = bound?.paddedMaps?.normal;
    expect(imagePixels.imageSize(normal?.image)).toEqual(imagePixels.imageSize(texture.image));
    expect(redRow(normal)).toEqual(row);
  });

  it('pads a map on the reported size of a diffuse whose AtlasTexture has a margin', async () => {
    const text = [
      bands('sheet', 6, 4),
      '[sub_resource type="AtlasTexture" id="diffuse"]\natlas = SubResource("sheet")\nregion = Rect2(0, 0, 6, 4)\nmargin = Rect2(0, 0, 3, 0)\n',
      bands('normal', 8, 4),
      canvasTexture(NORMAL_MAP),
    ].join('');
    const { texture, canvasTexture: bound } = await settled(sourceOf(text));

    // The reported 9 px hold three columns, where the sheet and the map hold two.
    expect(imagePixels.imageSize(texture.image)).toEqual({ width: 12, height: 4 });
    expect(imagePixels.imageSize(bound?.paddedMaps?.normal?.image)).toEqual({ width: 12, height: 4 });
  });

  it.each(['GradientTexture2D', 'AnimatedTexture'])(
    'copies both frames from separate AtlasTexture regions of one %s on the reported diffuse grid',
    async (sheet) => {
      const cell = (id: string, x: number, width: number) => `
[sub_resource type="AtlasTexture" id="${id}"]
atlas = SubResource("sheet")
region = Rect2(${x}, 0, ${width}, 4)
margin = Rect2(2, 2, 3, 0)
`;
      const paused = `
[sub_resource type="AnimatedTexture" id="sheet"]
pause = true
frame_0/texture = SubResource("frame")
`;
      const text = [
        sheet === 'AnimatedTexture' ? bands('frame', 12, 4) + paused : bands('sheet', 12, 4),
        cell('diffuse', 2, 6),
        cell('normal', 1, 6),
        cell('specular', 5, 5),
        canvasTexture(BOTH_MAPS),
      ].join('');
      const tiles = new Map([['0:0', { ...TILE, animation: TWO_FRAMES }]]);
      const players = new AnimatedTexturePlayers();
      const { result } = mount(sourceOf(text, { tiles }), ({ children }) => (
        <AnimatedTextureContext.Provider value={players}>
          <AnimatedTextureFrameSources players={players} />
          {children}
        </AnimatedTextureContext.Provider>
      ));
      await waitFor(() => expect(result.current.runtime).not.toBeNull());
      const { texture, canvasTexture: bound } = result.current.runtime!;

      expect(players.mounted.get()).toHaveLength(sheet === 'AnimatedTexture' ? 1 : 0);
      expect(result.current.drawn.size).toEqual({ width: 9, height: 4 });
      expect(redRow(texture)).toEqual([0, 0, 0, 0, 255, 255, 255, 255, 0, 0, 0, 0]);
      expect(redRow(bound?.paddedMaps?.normal)).toEqual([0, 0, 0, 0, 0, 0, 255, 255, 0, 0, 0, 0]);
      expect(redRow(bound?.paddedMaps?.specular)).toEqual([255, 255, 255, 255, 255, 255, 0, 0, 0, 0, 0, 0]);
    }
  );

  it.each([
    ['unset', ''],
    ['null', 'normal_texture = null'],
    ['an unknown resource', 'normal_texture = SubResource("gone")'],
  ])('gives no map for a slot that is %s', async (_, normal) => {
    const text = [bands('diffuse', 8, 4), canvasTexture(normal)].join('');
    const { canvasTexture: bound } = await settled(sourceOf(text));

    expect(bound?.paddedMaps).toEqual({ normal: null, specular: null });
  });

  /** `MAPPED` before an edit, with the copies that the edit asks for held back. */
  async function shownBeforeEdit() {
    const { result, rerender } = mount(sourceOf(MAPPED));
    await waitFor(() => expect(result.current.runtime).not.toBeNull());
    const shown = result.current.runtime!;
    return { result, shown, edit: rerender, held: heldJobs('padded-atlas') };
  }

  const edited = (diffuse: string, maps: string) =>
    [
      diffuse,
      bands('normal', 8, 4),
      bands('specular', 10, 4),
      bands('other', 8, 4),
      canvasTexture(maps),
    ].join('');
  const OTHER_NORMAL = 'normal_texture = SubResource("other")';

  it.each([
    ['another size', MAPPED.replace('width = 10', 'width = 12')],
    ['another resource', edited(bands('diffuse', 8, 4), OTHER_NORMAL)],
  ])('keeps the last set until the copy of a map with %s is built', async (_, text) => {
    const { result, shown, edit, held } = await shownBeforeEdit();

    edit(sourceOf(text));
    await waitFor(() => expect(held).toHaveLength(1));
    await act(nextTask);
    expect(result.current.runtime?.texture).toBe(shown.texture);
    expect(result.current.runtime?.canvasTexture?.paddedMaps).toEqual(shown.canvasTexture?.paddedMaps);

    await act(async () => {
      await held[0]!();
      await nextTask();
    });
    expect(result.current.runtime?.canvasTexture?.paddedMaps).not.toEqual(shown.canvasTexture?.paddedMaps);
  });

  it('keeps the last set while a slot gains its first map', async () => {
    const { result, rerender } = mount(sourceOf(edited(bands('diffuse', 8, 4), '')));
    await waitFor(() => expect(result.current.runtime).not.toBeNull());
    const held = heldJobs('padded-atlas');

    rerender(sourceOf(edited(bands('diffuse', 8, 4), NORMAL_MAP)));
    await waitFor(() => expect(held).toHaveLength(1));
    expect(result.current.runtime?.canvasTexture?.paddedMaps).toEqual({ normal: null, specular: null });
  });

  it('keeps the last set while a CanvasTexture that wraps the same file loads its map', async () => {
    const { loader, textures } = createFakeResourceLoader();
    textures.seed('res://tiles.png', new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4));
    const tables = sceneTables(
      ['[ext_resource type="Texture2D" path="res://tiles.png" id="file"]', bands('normal', 8, 4)]
        .concat(canvasTexture(NORMAL_MAP).replace('SubResource("diffuse")', 'ExtResource("file")'))
        .join('\n')
    );
    const source = (texture: string) => ({ ...GAPPED, texture: nodeReference(texture, tables) });
    const { result, rerender } = mount(source('ExtResource("file")'), ({ children }) => (
      <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>
    ));
    await waitFor(() => expect(result.current.runtime).not.toBeNull());
    const shown = result.current.runtime!;
    const held = heldJobs('padded-atlas', loader.jobRunner);

    rerender(source('SubResource("canvas")'));
    await waitFor(() => expect(held).toHaveLength(1));
    expect(result.current.runtime).toBe(shown);
  });

  it.each([
    ['diffuse', edited(bands('diffuse', 8, 4).replace('0, 0.5', '0, 0.7'), OTHER_NORMAL)],
    ['normal', edited(bands('diffuse', 8, 4), OTHER_NORMAL)],
    ['specular', edited(bands('diffuse', 8, 4), `${NORMAL_MAP}\nspecular_texture = SubResource("other")`)],
  ] as const)('disposes a replaced %s copy only once the next set is shown', async (slot, text) => {
    const { shown, edit, held } = await shownBeforeEdit();
    const replaced = { diffuse: shown.texture, ...shown.canvasTexture!.paddedMaps! }[slot]!;
    const disposed = vi.fn();
    replaced.addEventListener('dispose', disposed);
    const landing = async (copies: typeof held) =>
      act(async () => {
        await Promise.all(copies.map((land) => land()));
        await nextTask();
      });

    edit(sourceOf(text));
    await waitFor(() => expect(held).toHaveLength(slot === 'diffuse' ? 2 : 1));
    await landing(held.slice(0, -1));
    expect(disposed).not.toHaveBeenCalled();

    await landing(held.slice(-1));
    await waitFor(() => expect(disposed).toHaveBeenCalledTimes(1));
  });

  it('drops the last set when the source starts to pad', async () => {
    const { result, rerender } = mount(sourceOf(MAPPED, { usesTexturePadding: false }));
    await waitFor(() => expect(result.current.runtime).not.toBeNull());
    const held = heldJobs('padded-atlas');

    rerender(sourceOf(MAPPED));
    await waitFor(() => expect(held).toHaveLength(3));
    expect(result.current.runtime).toBeNull();
  });

  it.each([
    ['size', edited(bands('diffuse', 12, 4), OTHER_NORMAL), {}],
    [
      'resource',
      edited(bands('diffuse', 8, 4), OTHER_NORMAL).replace('SubResource("diffuse")', 'SubResource("normal")'),
      {},
    ],
    ['grid', edited(bands('diffuse', 8, 4), OTHER_NORMAL), { margins: { x: 0, y: 1 } }],
  ])('drops the last set when the diffuse has another %s', async (_, text, overrides) => {
    const { result, edit, held } = await shownBeforeEdit();

    edit(sourceOf(text, overrides));
    await waitFor(() => expect(held).not.toHaveLength(0));
    expect(result.current.runtime).toBeNull();
  });

  it('gives nothing while the texture of a map builds', async () => {
    const held = heldJobs('noise-texture-2d');
    const text = [
      bands('diffuse', 8, 4),
      '[sub_resource type="FastNoiseLite" id="noise"]\n',
      '[sub_resource type="NoiseTexture2D" id="normal"]\nwidth = 512\nheight = 512\nnoise = SubResource("noise")\n',
      canvasTexture(NORMAL_MAP),
    ].join('');
    const { result } = mount(sourceOf(text));
    await waitFor(() => expect(held).toHaveLength(1));
    const jobs = vi.mocked(inThreadJobRunner.run).mock;
    const diffuse = () => jobs.calls.findIndex(([kind]) => kind === 'padded-atlas');
    await waitFor(() => expect(diffuse()).not.toBe(-1));
    await act(async () => {
      await jobs.results[diffuse()]!.value;
      await nextTask();
    });

    expect(result.current.runtime).toBeNull();
  });

  it.each([
    ['a map that is a CanvasTexture', 'diffuse', 'inner'],
    ['a map beside a diffuse that is gone', 'gone', 'diffuse'],
  ])('leaves no work pending for %s', async (_, diffuse, normal) => {
    const { wrapper, work } = viewWrapper();
    const text = [
      bands('diffuse', 8, 4),
      '[sub_resource type="CanvasTexture" id="inner"]\ndiffuse_texture = SubResource("diffuse")\n',
      `[sub_resource type="CanvasTexture" id="canvas"]\ndiffuse_texture = SubResource("${diffuse}")\n`,
      `normal_texture = SubResource("${normal}")\n`,
    ].join('');
    mount(sourceOf(text), wrapper);

    await waitFor(() => expect([work().resources.pending(), work().textures.pending()]).toEqual([0, 0]));
  });

  it('gives no map for a map that is a CanvasTexture, and pads no copy of it (canvas_item.cpp:1802)', async () => {
    const jobs = vi.spyOn(inThreadJobRunner, 'run');
    const text = [
      bands('diffuse', 8, 4),
      bands('inner', 8, 4),
      '[sub_resource type="CanvasTexture" id="normal"]\ndiffuse_texture = SubResource("inner")\n',
      canvasTexture(NORMAL_MAP),
    ].join('');
    const { canvasTexture: bound } = await settled(sourceOf(text));

    expect(bound?.paddedMaps?.normal).toBeNull();
    expect(jobs.mock.calls.filter(([kind]) => kind === 'padded-atlas')).toHaveLength(1);
  });

  it('gives the placeholder for a map with no image (tile_set.cpp:5626)', async () => {
    const text = [
      bands('diffuse', 8, 4),
      '[sub_resource type="PlaceholderTexture2D" id="normal"]\nsize = Vector2(8, 4)\n',
      canvasTexture(NORMAL_MAP),
    ].join('');
    const { canvasTexture: bound } = await settled(sourceOf(text));

    expect(bound?.paddedMaps?.normal).toBe(texture2DPlaceholder());
  });

  it('pads the cell of a map that an AtlasTexture cuts, not its sheet', async () => {
    const text = [
      bands('diffuse', 8, 4),
      bands('sheet', 16, 4),
      '[sub_resource type="AtlasTexture" id="normal"]\natlas = SubResource("sheet")\nregion = Rect2(4, 0, 8, 4)\n',
      canvasTexture(NORMAL_MAP),
    ].join('');
    const { canvasTexture: bound } = await settled(sourceOf(text));

    expect(redRow(bound?.paddedMaps?.normal)).toEqual([0, 0, 0, 0, 255, 255, 255, 255]);
  });

  it('draws every texture unpadded when it cannot read one map', async () => {
    const read = imagePixels.readImagePixels;
    vi.spyOn(imagePixels, 'readImagePixels').mockImplementation((image) =>
      imagePixels.imageSize(image)?.width === 12 ? undefined : read(image)
    );
    const text = [
      bands('diffuse', 8, 4),
      bands('normal', 8, 4),
      bands('specular', 12, 4),
      canvasTexture(BOTH_MAPS),
    ].join('');
    const { drawn, texture, canvasTexture: bound, isUnreadable } = await settled(sourceOf(text));

    expect(isUnreadable).toBe(true);
    expect(texture).toBe(drawn.texture);
    expect(bound).toBe(drawn.canvasTexture);
  });

  it('pads the diffuse alone for an AtlasTexture over a CanvasTexture (tile_set.cpp:5722-5725)', async () => {
    const outer = '[sub_resource type="AtlasTexture" id="outer"]\natlas = SubResource("canvas")\n';
    const text = `${MAPPED}${outer}region = Rect2(0, 0, 8, 4)\n`;
    const { drawn, canvasTexture: bound, sampler, texture } = await settled(sourceOf(text, {}, 'outer'));

    expect(drawn.canvasTexture).toBeDefined();
    expect(texture).not.toBe(drawn.texture);
    expect(bound).toBeUndefined();
    expect(sampler).toBe(LAYER_SAMPLER);
  });

  it('gives the CanvasTexture itself for a source with no padding', async () => {
    const jobs = vi.spyOn(inThreadJobRunner, 'run');
    const source = sourceOf(MAPPED, { usesTexturePadding: false });
    const { drawn, texture, canvasTexture: bound, sampler, isUnreadable } = await settled(source);

    expect(isUnreadable).toBe(false);
    expect(texture).toBe(drawn.texture);
    expect(bound).toBe(drawn.canvasTexture);
    expect(sampler).toBe(drawn.sampler);
    expect(jobs).not.toHaveBeenCalled();
  });
});
