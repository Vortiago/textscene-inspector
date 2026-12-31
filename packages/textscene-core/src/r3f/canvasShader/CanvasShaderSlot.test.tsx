import { act, StrictMode, type ReactNode } from 'react';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { CANVAS_ITEM_MATERIAL } from '../../resources/materials/canvasitemmaterial/kind';
import { loadedValue, sceneTables } from '../../resources/reading/reading.testkit';
import { nodeReference } from '../../resources/reading/scopedReference';
import { parseTresFile } from '../../parser/parsedResource';
import { Sprite2D } from '../../nodes/2d/sprite2d/Component';
import { parseSprite2D } from '../../nodes/2d/sprite2d/parser';
import { SceneStack } from '../testing/SceneStack';
import { FakeWorker } from '../../workers/fakeWorker.testkit';
import { ResourceLoader } from '../../resources/ResourceLoader';
import { ResourceLoaderProvider } from '../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { texture2DPlaceholder, texture3DPlaceholder } from '../../resources/textures/texture2DPlaceholder';
import { topDownTexture } from '../../resources/textures/topDownTexture';
import { watchSampler } from '../shaderTextures/samplerBinding.testkit';
import { sharedDefaultTexture } from '../../shaders/uniforms/defaultTextures';
import { HierarchyProvider } from '../contexts/HierarchyContext';
import { JobRecorder } from '../frameProfile/jobRecorder';
import { jobScene, noiseSheet } from '../frameProfile/jobRecorder.testkit';
import { loadWorkerJobs } from '../../workers/loadWorkerJobs';
import { resetProceduralTextures } from '../../resources/textures/proceduralBuilds';
import {
  cacheProceduralTexture,
  cachedProceduralTexture,
  proceduralTexture,
  proceduralTextureKey,
} from '../../resources/textures/proceduralTextureCache';
import { useProceduralTexture } from '../../resources/useProceduralTexture';
import { TEXTURE_2D } from '../../resources/textures/texture2d/kind';
import type { CanvasItemTexture } from '../canvasItemTexture';
import { CanvasTextureBinding } from '../../shaders/canvas/canvasTexture';
import { CanvasShaderSlot } from './CanvasShaderSlot';
import type { CanvasShaderDraw } from './canvasShaderDraw';
import { loadCanvasShaderDraw } from './loadCanvasShaderDraw';
import { useAtlasOfImage } from './paddedAtlasTexture.testkit';
import { defaultTileData, type AtlasSourceModel } from '../../resources/tileset/types';
import { TileShaderRun } from './TileShaderRun';
import { tileTextureAt } from '../../resources/tileset/testing/tileTexture';
import { inThreadJobRunner } from '../../workers/resourceJobs';
import { fakeTiledUploads } from '../tiledUpload/fakeTiledUploads.testkit';
import { CanvasItemInstanceValues } from '../instanceUniforms/canvasInstanceValues';
import { globalShaderUniformsOf } from '../../shaders/uniforms/globalShaderUniforms';
import { useThree } from '@react-three/fiber';
import { CanvasFrameStepsProvider, createCanvasFrameSteps } from '../world2D/canvasFrameSequence';

const nodesHandler = vi.hoisted(() => ({ state: 'ready' as 'ready' | 'loading' }));
vi.mock('../canvasRenderer/canvasNodesHandler', () => ({ useNodesHandler: () => nodesHandler.state }));
const shaderOptions = vi.hoisted(() => ({}));
vi.mock('../projectShaderOptions', () => ({ useProjectShaderOptions: () => shaderOptions }));

const REFUSED = 'shader_type canvas_item;\nvoid fragment() { COLOR = 1; }\n';
const RECT = { x: 0, y: 0, w: 8, h: 4 };
const WHITE = { r: 1, g: 1, b: 1, a: 1 };

function shaderOf(code: string): ShaderText {
  return { code, file: 'res://a.gdshader', parameters: {}, textures: {} };
}

const COMPILED = 'shader_type canvas_item;\nvoid fragment() { COLOR = vec4(1.0); }\n';
const SAMPLER = { filter: 0, repeat: 0 };
const TEXTURE = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);

function parseShader(comment: string, value = '0.5') {
  return loadedValue(
    CANVAS_ITEM_MATERIAL,
    'SubResource("material")',
    `
[sub_resource type="Shader" id="code"]
code = "shader_type canvas_item; uniform float gain; void fragment() { COLOR *= gain; }"

[sub_resource type="ShaderMaterial" id="material"]
shader = SubResource("code")
shader_parameter/gain = ${value}
; ${comment}
`
  ).shader!;
}

function sampledShader(seed: number, name: string) {
  return loadedValue(
    CANVAS_ITEM_MATERIAL,
    'SubResource("material")',
    `
[sub_resource type="FastNoiseLite" id="field"]
seed = ${seed}

[sub_resource type="NoiseTexture2D" id="${name}"]
width = 4
height = 4
noise = SubResource("field")

[sub_resource type="Shader" id="code"]
code = "shader_type canvas_item; uniform sampler2D tint; void fragment() { COLOR *= texture(tint, UV); }"

[sub_resource type="ShaderMaterial" id="material"]
shader = SubResource("code")
shader_parameter/tint = SubResource("${name}")
`
  ).shader!;
}

function slotOf(
  shader: ShaderText,
  rectX = 0,
  texture: THREE.Texture = TEXTURE,
  canvasTexture?: CanvasItemTexture
) {
  return (
    <CanvasShaderSlot
      shader={shader}
      commands={[
        {
          kind: 'rect',
          region: { rect: { ...RECT, x: rectX }, source: RECT, clipUv: false },
          modulate: WHITE,
        },
      ]}
      texture={texture}
      canvasTexture={canvasTexture}
      sampler={SAMPLER}
      finalModulate={WHITE}
      firstOrder={0}
    />
  );
}

async function renderSlot(code: string) {
  return ReactThreeTestRenderer.create(slotOf(shaderOf(code)));
}

function drawn(renderer: Awaited<ReturnType<typeof renderSlot>>): string[] {
  return renderer.scene.children.map((child) => `${child.type}:${child.props.name ?? ''}`);
}

/** Waits for the slot's draw module, the import the slot itself starts, and the render it causes. */
async function settle() {
  await import('./canvasShaderDraw');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  nodesHandler.state = 'ready';
});

async function mountTiled(slot: ReactNode) {
  await loadCanvasShaderDraw();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  return ReactThreeTestRenderer.create(slot);
}

async function finishLinks() {
  await act(async () => {
    await vi.runAllTimersAsync();
  });
}

function tileRun(seed: number, change: string) {
  const next = seed !== 1;
  const id = next && (change === 'resource' || change === 'wrapper') ? 'B' : 'A';
  const ref = `SubResource("${id}")`;
  const texture = tileTextureAt(change === 'wrapper' ? 'SubResource("canvas")' : ref, [
    { id: 'field', type: 'FastNoiseLite', data: { seed: String(seed) } },
    {
      id,
      type: 'NoiseTexture2D',
      data: { noise: 'SubResource("field")', width: next && change === 'size' ? '9' : '8', height: '8' },
    },
    { id: 'canvas', type: 'CanvasTexture', data: { diffuse_texture: ref } },
  ]);
  return tileOf(texture, parseShader('tile'), next ? change : '');
}

function tileOf(texture: AtlasSourceModel['texture'], shader: ShaderText, change = '') {
  const size = { x: 4, y: 4 };
  const origin = { x: 0, y: 0 };
  const tileData = defaultTileData();
  const tile = {
    sizeInAtlas: { x: change === 'wider' ? 2 : 1, y: 1 },
    animation: null,
    alternatives: new Map([[0, tileData]]),
  };
  const atlasCoords = change === 'moved' ? { x: 1, y: 0 } : origin;
  const tiles = new Map([[change === 'moved' ? '1:0' : '0:0', tile]]);
  if (change === 'added') tiles.set('1:0', tile);
  const source = {
    texture,
    margins: change === 'grid' ? { x: 1, y: 0 } : origin,
    separation: origin,
    textureRegionSize: size,
    usesTexturePadding: change !== 'raw',
    tiles,
  };
  return (
    <TileShaderRun
      shader={shader}
      source={source}
      cells={[{ coords: origin, atlasCoords, alternativeId: 0, sourceId: 0, source, tile, tileData }]}
      tileSet={{ shape: 0, layout: 0, offsetAxis: 0, tileSize: size, usesUvClipping: false }}
      finalModulate={WHITE}
      sampler={SAMPLER}
      renderOrder={0}
      itemOrigin={origin}
    />
  );
}

function mappedTile(crop: string, seed: number, edit: string) {
  const array = crop !== 'whole';
  const blue = 'SubResource("blue")';
  const red = 'SubResource("red")';
  const pair = edit === 'change' ? [blue, red] : [red, blue];
  const parameters = [
    `shader_parameter/a = ${blue}`,
    `shader_parameter/b = ${array ? `[${pair.join(', ')}]` : pair[0]}`,
  ];
  if (edit === 'order') parameters.reverse();
  const text = `
[sub_resource type="Gradient" id="gradient"]

[sub_resource type="GradientTexture1D" id="blue"]
gradient = SubResource("gradient")
width = 16

[sub_resource type="GradientTexture1D" id="red"]
gradient = SubResource("gradient")
width = 32

[sub_resource type="FastNoiseLite" id="field"]
seed = ${seed}

[sub_resource type="NoiseTexture2D" id="sheet"]
noise = SubResource("field")
width = 8
height = 24

[sub_resource type="CanvasTexture" id="layer"]
diffuse_texture = SubResource("sheet")
${crop === 'partial' ? 'specular' : 'normal'}_texture = SubResource("blue")

[sub_resource type="AtlasTexture" id="cell"]
atlas = SubResource("layer")
region = Rect2(${crop === 'partial' ? '0, 2, 8, 20' : '0, 0, 8, 24'})

[sub_resource type="CanvasTexture" id="outer"]
diffuse_texture = SubResource("cell")
specular_texture = SubResource("red")

[sub_resource type="Shader" id="code"]
code = "shader_type canvas_item;
uniform sampler2D a;
uniform sampler2D b${array ? '[2]' : ''};
void fragment() { COLOR *= texture(a, UV) + texture(b${array ? '[0]' : ''}, UV); }"

[sub_resource type="ShaderMaterial" id="material"]
shader = SubResource("code")
${parameters.join('\n')}
; ${edit}
`;
  const shader = loadedValue(CANVAS_ITEM_MATERIAL, 'SubResource("material")', text).shader!;
  const ref = crop === 'outer' ? 'SubResource("outer")' : 'SubResource("cell")';
  return tileOf(tileTextureAt(ref, sceneTables(text).internalResources), shader);
}

const FIELD = 'SubResource("field")';

function noiseShader(dimension: '2D' | '3D', noise: string, id = 'A', seed = 7, size = 24) {
  const volume = dimension === '3D';
  const text = `
${noise.startsWith('ExtResource') ? '[ext_resource type="FastNoiseLite" path="res://field.tres" id="file"]' : ''}
${noise === FIELD ? `[sub_resource type="FastNoiseLite" id="field"]\nseed = ${seed}\nfractal_type = 0` : ''}

[sub_resource type="NoiseTexture${dimension}" id="${id}"]
width = ${size}
height = ${size}
${volume ? `depth = ${size}` : ''}
${noise ? `noise = ${noise}` : ''}

[sub_resource type="Shader" id="code"]
code = "shader_type canvas_item;
uniform sampler${dimension} volume : hint_default_black, filter_nearest, repeat_disable;
void fragment() { COLOR = texture(volume, ${volume ? 'vec3(UV, 0.5)' : 'UV'}); }"

[sub_resource type="ShaderMaterial" id="material"]
shader = SubResource("code")
shader_parameter/volume = SubResource("${id}")
`;
  return loadedValue(CANVAS_ITEM_MATERIAL, 'SubResource("material")', text).shader!;
}

async function mountSampler(dimension: '2D' | '3D', loader = new ResourceLoader()) {
  resetProceduralTextures();
  await loadWorkerJobs();
  await loadCanvasShaderDraw();
  let revision = 0;
  const jobs = new JobRecorder(() => revision).view();
  const { writes, bound: current } = watchSampler('volume');
  const render = (shader: ShaderText) => (
    <ResourceLoaderProvider loader={loader}>
      <HierarchyProvider value={{ sceneGraph: null, panelId: 'sampler', jobs }}>
        {slotOf(shader, ++revision)}
      </HierarchyProvider>
    </ResourceLoaderProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(render(noiseShader(dimension, FIELD)));
  const bound = () => current() as THREE.DataTexture | THREE.Data3DTexture;
  const update = (shader: ShaderText) => renderer.update(render(shader));
  const draw = () => renderer.scene.children[0]!.instance;
  const close = async () => {
    await renderer.unmount();
    loader.jobRunner.dispose();
    resetProceduralTextures();
  };
  return { jobs, writes, bound, draw, update, close };
}

describe('a reused canvas material', () => {
  it.each(['2D', '3D'] as const)(
    'restores the %s hint after deleting the sampler line',
    async (dimension) => {
      const { bound, update, close } = await mountSampler(dimension);
      const shader = noiseShader(dimension, FIELD);
      const original = bound();
      const dispose = vi.spyOn(original, 'dispose');
      await update({ ...shader, textures: {} });
      const fallback = sharedDefaultTexture(dimension === '2D' ? 'flat' : 'volume', 'black');
      expect(bound()).toBe(fallback);
      expect(dispose).toHaveBeenCalledOnce();
      await update(shader);
      expect(bound().image).toBe(original.image);
      await close();
    }
  );

  it('binds the shared checkerboard when a Sprite2D directly draws a NoiseTexture2D with no noise', async () => {
    await loadCanvasShaderDraw();
    const { loader } = createFakeResourceLoader();
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    const tables = sceneTables('[sub_resource type="NoiseTexture2D" id="A"]\nwidth = 48\nheight = 24');
    const properties = parseSprite2D(
      { type: 'node', attributes: { type: 'Sprite2D', name: 'S' } },
      { texture: 'SubResource("A")' }
    );
    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack scene={tables} loader={loader} workspace="2d">
        <Sprite2D node={{ rawProperties: {}, name: 'S', type: 'Sprite2D', children: [], properties }} />
      </SceneStack>
    );
    expect(bind.mock.calls.at(-1)?.[0]).toBe(topDownTexture(texture2DPlaceholder()));
    await renderer.unmount();
  });

  it.each(['2D', '3D'] as const)(
    'binds the %s checker through a second save and restores the noise',
    async (dimension) => {
      const { jobs, bound, draw, update, close } = await mountSampler(dimension);
      const original = draw();
      const image = bound().image;
      expect(image.width).toBe(24);
      const placeholder =
        dimension === '2D' ? topDownTexture(texture2DPlaceholder()) : texture3DPlaceholder();
      await update(noiseShader(dimension, ''));
      const checker = bound();
      expect(checker.image).toBe(placeholder.image);
      expect(draw()).toBe(original);
      const bytes = checker.image.data!;
      const now = performance.now();
      expect(jobs.upload(bytes.buffer, bytes.byteLength, now, now)).toBeNull();
      await update(noiseShader(dimension, 'null'));
      expect(bound()).toBe(checker);
      expect(draw()).toBe(original);
      await update(noiseShader(dimension, FIELD));
      expect(bound().image).toBe(image);
      expect(draw()).toBe(original);
      const replacement = noiseShader(dimension, '', 'B');
      await update(replacement);
      expect(bound().image).toBe(placeholder.image);
      const next = bound();
      await update(noiseShader(dimension, '', 'B'));
      expect(bound()).toBe(next);
      await update({ ...replacement, textures: {}, parameters: { volume: 'null' } });
      expect(bound()).toBe(sharedDefaultTexture(dimension === '2D' ? 'flat' : 'volume', 'black'));
      expect(jobs.recorder.snapshot().summary).toMatchObject({ jobs: 1, uploads: 0 });
      await close();
    }
  );

  it('keeps a seed edit visible but never binds its image to a new owner while a volume builds', async () => {
    const worker = new FakeWorker();
    const loader = new ResourceLoader(undefined, { createWorker: () => worker });
    const { writes, bound, update, close } = await mountSampler('3D', loader);
    const original = bound();
    await update(noiseShader('3D', FIELD, 'A', 22));
    await vi.waitFor(() => expect(worker.held).toMatchObject([{ job: 'noise-texture-3d' }]));
    expect(bound()).toBe(original);
    await act(async () => worker.respond());
    const edited = bound().image;
    expect(edited.data).not.toEqual(original.image.data);
    writes.mockClear();
    await update(noiseShader('3D', FIELD, 'B', 87, 48));
    await vi.waitFor(() => expect(worker.held).toMatchObject([{ job: 'noise-texture-3d' }]));
    expect(bound()).toBe(sharedDefaultTexture('volume', 'black'));
    expect(
      writes.mock.calls.some(([value]) => value instanceof THREE.Texture && value.image === edited)
    ).toBe(false);
    await update(noiseShader('3D', FIELD, 'B', 87, 48));
    expect(bound()).toBe(sharedDefaultTexture('volume', 'black'));
    await act(async () => worker.respond());
    expect(bound().image.data).toHaveLength(48 ** 3);
    expect(worker.held).toHaveLength(0);
    await close();
  });

  it.each(['2D', '3D'] as const)(
    'uses the %s hint for a missing or pending source until it arrives',
    async (dimension) => {
      const fake = createFakeResourceLoader();
      const { bound, update, draw, close } = await mountSampler(dimension, fake.loader);
      const original = draw();
      const fallback = sharedDefaultTexture(dimension === '2D' ? 'flat' : 'volume', 'black');
      await update(noiseShader(dimension, 'SubResource("absent")'));
      expect(bound()).toBe(fallback);
      await update(noiseShader(dimension, 'ExtResource("file")'));
      expect(bound()).toBe(fallback);
      const field = parseTresFile('[gd_resource type="FastNoiseLite" format=3]\n[resource]\nseed = 31');
      await act(async () => fake.resources._resolve('res://field.tres', field));
      expect(bound().image.width).toBe(24);
      expect(draw()).toBe(original);
      await close();
    }
  );
});

describe('CanvasShaderSlot', () => {
  it('holds frame writers off the old sheet while the new normal map loads', async () => {
    await loadCanvasShaderDraw();
    const { loader, textures } = createFakeResourceLoader();
    textures.seed('res://a.png', TEXTURE);
    const drawRef = { current: null as CanvasShaderDraw | null };
    const props = slotOf(shaderOf(COMPILED)).props;
    const render = (sheet: THREE.Texture, normal: string) => {
      const canvas = loadedValue(
        TEXTURE_2D,
        'SubResource("canvas")',
        `[ext_resource type="Texture2D" path="res://${normal}.png" id="map"]
[sub_resource type="CanvasTexture" id="canvas"]
normal_texture = ExtResource("map")`
      );
      if (canvas.form !== 'canvas') throw new Error(`expected a CanvasTexture, got ${canvas.form}`);
      return (
        <ResourceLoaderProvider loader={loader}>
          <CanvasShaderSlot
            {...props}
            texture={sheet}
            canvasTexture={{ sampler: SAMPLER, slot: canvas.canvasTexture }}
            drawRef={drawRef}
          />
        </ResourceLoaderProvider>
      );
    };
    const renderer = await ReactThreeTestRenderer.create(render(TEXTURE, 'a'));
    const original = drawRef.current;
    expect(original?.source).toBe(topDownTexture(TEXTURE));
    const next = TEXTURE.clone();
    await renderer.update(render(next, 'b'));
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
    expect(original?.source).toBe(topDownTexture(TEXTURE));
    expect(drawRef.current).toBeNull();
    await act(async () => textures._resolve('res://b.png', TEXTURE.clone()));
    expect(drawRef.current?.source).toBe(topDownTexture(next));
    await renderer.unmount();
  });

  it('keeps frame writers on a draw with no sheet while its first normal map loads', async () => {
    await loadCanvasShaderDraw();
    const { loader } = createFakeResourceLoader();
    const drawRef = { current: null as CanvasShaderDraw | null };
    const { props } = slotOf(shaderOf(COMPILED));
    const canvas = loadedValue(
      TEXTURE_2D,
      'SubResource("canvas")',
      `[ext_resource type="Texture2D" path="res://a.png" id="map"]
[sub_resource type="CanvasTexture" id="canvas"]
normal_texture = ExtResource("map")`
    );
    if (canvas.form !== 'canvas') throw new Error(`expected a CanvasTexture, got ${canvas.form}`);
    const render = (canvasTexture?: CanvasItemTexture) => (
      <ResourceLoaderProvider loader={loader}>
        <CanvasShaderSlot {...props} texture={null} canvasTexture={canvasTexture} drawRef={drawRef} />
      </ResourceLoaderProvider>
    );
    const renderer = await ReactThreeTestRenderer.create(render());
    const draw = drawRef.current;
    expect(draw).not.toBeNull();
    await renderer.update(render({ sampler: SAMPLER, slot: canvas.canvasTexture }));
    expect(drawRef.current).toBe(draw);
    await renderer.unmount();
  });

  it('holds frame writers off a retained sheet until the replacement upload completes', async () => {
    const { wrapper: Uploads, pending } = fakeTiledUploads();
    const drawRef = { current: null as CanvasShaderDraw | null };
    const props = slotOf(shaderOf(COMPILED)).props;
    const render = (texture: THREE.Texture) => (
      <Uploads>
        <CanvasShaderSlot {...props} texture={texture} drawRef={drawRef} />
      </Uploads>
    );
    const renderer = await mountTiled(render(TEXTURE));
    await finishLinks();
    await act(async () => pending[0]!.finish(true));
    const draw = drawRef.current;
    expect(draw).not.toBeNull();
    await renderer.update(render(TEXTURE.clone()));
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
    expect(drawRef.current).toBeNull();
    await act(async () => pending[1]!.finish(true));
    expect(drawRef.current).toBe(draw);
    await renderer.unmount();
  });

  it.each([
    ['tile', 'resource', 'upload', true],
    ['sprite', 'resource', 'upload', true],
    ['tile', 'scene', 'upload', false],
    ['sprite', 'wrapped', 'upload', false],
    ['tile', 'external', 'worker', false],
    ['sprite', 'external', 'upload', true],
    ['tile', 'wrapped', 'worker', true],
    ['sprite', 'resource', 'worker', false],
    ['sprite', 'resource', 'sync', true],
    ['tile', 'seed', 'worker', false],
    ['sprite', 'seed', 'worker', true],
    ['tile', 'seed', 'upload', true],
    ['sprite', 'seed', 'upload', false],
  ] as const)(
    'checks the %s source on a %s edit during %s, recording %s',
    async (kind, change, stage, record) => {
      resetProceduralTextures();
      await loadWorkerJobs();
      await loadCanvasShaderDraw();
      const first = jobScene().scene;
      const second = jobScene().scene;
      let revision = 1;
      const jobs = record ? new JobRecorder(() => revision).view() : undefined;
      const worker = new FakeWorker();
      const loader = new ResourceLoader(undefined, { createWorker: () => worker });
      const compatible = change === 'seed';
      const size = stage === 'worker' && !compatible ? 384 : 8;
      const waitForNoise = () =>
        vi.waitFor(() => expect(worker.held).toMatchObject([{ job: 'noise-texture-2d' }]));
      const external = change === 'external';
      if (external) {
        const files = [1, 2].map((seed) =>
          parseTresFile(`[gd_resource type="NoiseTexture2D" format=3]
[sub_resource type="FastNoiseLite" id="field"]
seed = ${seed}
fractal_type = 0
[resource]
width = ${size}
height = ${size}
noise = SubResource("field")`)
        );
        vi.spyOn(loader.resources, 'getCached').mockImplementation(
          (path) => files[path === 'res://a.tres' ? 0 : 1]!
        );
        vi.spyOn(loader.loadOutcomes, 'getCached').mockReturnValue(null);
      }
      const { wrapper: Uploads, pending } = fakeTiledUploads();
      const active = () => pending.filter((upload) => !upload.cancelled);
      const layer = (next: boolean, name: string) => {
        const id = next && (change === 'resource' || change === 'wrapped') ? 'B' : 'A';
        const ref = external
          ? 'ExtResource("1_hq7x2")'
          : change === 'wrapped' || compatible
            ? 'SubResource("crop")'
            : `SubResource("${id}")`;
        const text = `
${external ? `[ext_resource type="Texture2D" path="res://${next ? 'b' : 'a'}.tres" id="1_hq7x2"]` : ''}
[sub_resource type="FastNoiseLite" id="field"]
seed = ${next ? 2 : 1}
fractal_type = 0

[sub_resource type="NoiseTexture2D" id="${id}"]
width = ${size}
height = ${size}
noise = SubResource("field")

[sub_resource type="CanvasTexture" id="canvas"]
diffuse_texture = SubResource("${id}")

[sub_resource type="AtlasTexture" id="crop"]
atlas = SubResource("canvas")
region = Rect2(0, 1, 8, 6)

[sub_resource type="Shader" id="code"]
code = "shader_type canvas_item; void fragment() { COLOR *= vec4(0.5); }"

[sub_resource type="ShaderMaterial" id="material"]
shader = SubResource("code")
; save ${revision}`;
        const tables = sceneTables(text);
        const material = 'SubResource("material")';
        const properties = parseSprite2D(
          { type: 'node', attributes: { type: 'Sprite2D', name } },
          { texture: ref, material }
        );
        const shader = loadedValue(CANVAS_ITEM_MATERIAL, material, text).shader!;
        const scene = next && change === 'scene' ? second : first;
        return (
          <HierarchyProvider value={{ sceneGraph: null, panelId: name, jobs, scene }}>
            <SceneStack scene={tables} loader={loader} workspace="2d">
              <group name={name} visible={next} position-x={revision}>
                {kind === 'tile' ? (
                  tileOf(nodeReference(ref, tables), shader, 'raw')
                ) : (
                  <Sprite2D
                    node={{ rawProperties: {}, name: 'Sprite', type: 'Sprite2D', children: [], properties }}
                  />
                )}
              </group>
            </SceneStack>
          </HierarchyProvider>
        );
      };
      const render = (next = false, twin = false) => (
        <Uploads>
          {layer(next, 'File')}
          {twin && layer(true, 'Twin')}
        </Uploads>
      );
      const renderer = await ReactThreeTestRenderer.create(render());
      const file = () => renderer.scene.findByProps({ name: 'File' }).findAllByType('Mesh');
      if (size === 384) {
        await waitForNoise();
        await act(async () => worker.respond());
      }
      await vi.waitFor(() => expect(active()).toHaveLength(1));
      const original = active()[0]!;
      await act(async () => original.finish(true));
      await vi.waitFor(() => expect(file()).toHaveLength(1));
      const mesh = file()[0]!.instance;
      const twin = stage === 'upload';
      if (twin) {
        revision++;
        await renderer.update(render(false, true));
        await vi.waitFor(() => expect(active()).toHaveLength(2));
      }
      revision++;
      await renderer.update(render(true, twin));
      if (stage === 'worker') {
        await waitForNoise();
        expect(file().length).toBe(compatible ? 1 : 0);
        await act(async () => worker.respond());
      }
      if (stage === 'sync') {
        expect(worker.held).toHaveLength(0);
        expect(jobs!.recorder.snapshot().jobs.at(-1)).toMatchObject({ attempts: [{ path: 'sync' }] });
      }
      await vi.waitFor(() => expect(active()).toHaveLength(twin ? 2 : 1));
      const uploading = active()[0]!;
      expect(uploading.texture).not.toBe(original.texture);
      if (twin) expect(active()[1]!.texture).toBe(uploading.texture);
      expect(file().length).toBe(compatible ? 1 : 0);
      revision++;
      await renderer.update(render(true, twin));
      expect(active()[0]).toBe(uploading);
      expect(file()[0]?.instance).toBe(compatible ? mesh : undefined);
      if (jobs) expect(jobs.recorder.snapshot().summary.discarded).toBe(compatible ? 0 : 1);
      if (compatible) {
        revision++;
        await renderer.update(render(false, twin));
        expect(active().some((entry) => entry.texture === original.texture)).toBe(true);
        expect(file()[0]?.instance).toBe(mesh);
        revision++;
        await renderer.update(render(true, twin));
        expect(file()[0]?.instance).toBe(mesh);
        expect(worker.held).toHaveLength(0);
      }
      await act(async () => active().forEach((entry) => entry.finish(true)));
      await vi.waitFor(() => expect(file()).toHaveLength(1));
      await renderer.unmount();
      resetProceduralTextures();
    }
  );

  it.each(['whole', 'partial', 'outer'])(
    'keeps the %s mapped crop and sampler bindings across comments and parameter reordering',
    async (crop) => {
      resetProceduralTextures();
      await loadWorkerJobs();
      await loadCanvasShaderDraw();
      let revision = 1;
      const jobs = new JobRecorder(() => revision).view();
      const value = { sceneGraph: null, panelId: 'tiles', jobs };
      const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
      queue.needsTiling = (texture) => (texture.image as { height: number }).height > 1;
      const render = (seed: number, edit: string) => (
        <HierarchyProvider value={value}>
          <Uploads>{mappedTile(crop, seed, edit)}</Uploads>
        </HierarchyProvider>
      );
      const renderer = await ReactThreeTestRenderer.create(render(1, 'open'));
      const mesh = () => renderer.scene.findAllByType('Mesh')[0]?.instance;
      const active = () => pending.filter((entry) => !entry.cancelled);
      const current = () => active()[0];
      await vi.waitFor(async () => {
        await act(async () => active().forEach((entry) => entry.finish(true)));
        expect(mesh()).toBeDefined();
      });
      const first = current()!;
      const original = mesh();
      revision++;
      await renderer.update(render(2, 'seed'));
      await vi.waitFor(() => expect(first.cancelled && current()).toBeTruthy());
      const upload = current()!;
      const issued = pending.length;
      // A noise and a padding for each seed. The outer CanvasTexture pads its specular map once.
      const jobCount = crop === 'outer' ? 5 : 4;
      for (const edit of ['comment', 'another', 'order']) {
        revision++;
        await renderer.update(render(2, edit));
        await settle();
        expect(mesh()).toBe(original);
        expect(current()).toBe(upload);
        expect(pending).toHaveLength(issued);
        expect(jobs.recorder.snapshot().summary).toMatchObject({ jobs: jobCount, discarded: 0 });
      }
      revision++;
      await renderer.update(render(2, 'change'));
      expect(upload.cancelled).toBe(true);
      expect(mesh()).toBeUndefined();
      await renderer.unmount();
      resetProceduralTextures();
    }
  );

  it.each(['resource', 'wrapper', 'grid', 'size', 'wider', 'added', 'moved', 'seed'])(
    'shows and credits only a compatible tile draw on a cached %s edit',
    async (change) => {
      resetProceduralTextures();
      await loadWorkerJobs();
      await loadCanvasShaderDraw();
      let revision = 1;
      const jobs = new JobRecorder(() => revision).view();
      const value = { sceneGraph: null, panelId: 'layers', jobs };
      const { wrapper: Uploads, pending } = fakeTiledUploads();
      const active = () => pending.filter((upload) => !upload.cancelled);
      const render = (seed: number, twin = true) => (
        <HierarchyProvider value={value}>
          <Uploads>
            <group name="File" visible={seed !== 1}>
              {tileRun(seed, change)}
            </group>
            {twin && <group name="Twin">{tileRun(2, change)}</group>}
          </Uploads>
        </HierarchyProvider>
      );
      const band = (entry: (typeof pending)[number]) => {
        const data = (entry.texture as THREE.DataTexture).image.data!;
        const now = performance.now();
        return jobs.upload(data.buffer, data.byteLength, now, now)!;
      };
      const renderer = await ReactThreeTestRenderer.create(render(1, false));
      const file = () => renderer.scene.findByProps({ name: 'File' }).findAllByType('Mesh');
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      const old = band(pending[0]!);
      const dispose = vi.spyOn(pending[0]!.texture, 'dispose');
      await act(async () => pending[0]!.finish(true));
      await vi.waitFor(() => expect(file()).toHaveLength(1));
      revision++;
      await renderer.update(render(1));
      await vi.waitFor(() => expect(pending).toHaveLength(2));
      const latest = band(pending[1]!);
      revision++;
      await renderer.update(render(2));
      const compatible = change === 'seed';
      expect(file().length).toBe(compatible ? 1 : 0);
      expect(dispose).toHaveBeenCalledTimes(compatible ? 0 : 1);
      expect(jobs.recorder.snapshot().summary.discarded).toBe(compatible ? 0 : 2);
      if (compatible) {
        jobs.begin(7);
        jobs.sample(old);
        jobs.drawn(revision);
      }
      revision++;
      await renderer.update(render(3));
      await vi.waitFor(() =>
        expect(active().some((entry) => entry.texture !== pending[1]!.texture)).toBe(true)
      );
      revision++;
      await renderer.update(render(2));
      expect(file().length).toBe(compatible ? 1 : 0);
      expect(active()).toHaveLength(2);
      expect(active().every((entry) => entry.texture === pending[1]!.texture)).toBe(true);
      await act(async () => active().forEach((entry) => entry.finish(true)));
      await vi.waitFor(() => expect(file()).toHaveLength(1));
      jobs.begin(8);
      jobs.sample(latest);
      jobs.drawn(revision);
      await renderer.unmount();
      expect(dispose).toHaveBeenCalledOnce();
      const frames = jobs.recorder.snapshot().jobs.map((job) => job.deliveries[0]!.firstFrame);
      expect(frames).toEqual([compatible ? 7 : null, compatible ? 7 : null, 8, 8, null, null]);
      resetProceduralTextures();
    }
  );

  it('credits the surviving Sprite2D when two revisions share the same upload', async () => {
    resetProceduralTextures();
    await loadCanvasShaderDraw();
    let revision = 1;
    const jobs = new JobRecorder(() => revision).view();
    const value = { sceneGraph: null, panelId: 'sprites', jobs };
    const worker = new FakeWorker();
    const loader = new ResourceLoader(undefined, { createWorker: () => worker });
    const scene = sceneTables(`[sub_resource type="FastNoiseLite" id="field"]
seed = 19
fractal_type = 0

[sub_resource type="NoiseTexture2D" id="sheet"]
width = 384
height = 384
noise = SubResource("field")`);
    const { wrapper: Uploads, pending } = fakeTiledUploads();
    const properties = parseSprite2D(
      { type: 'node', attributes: { type: 'Sprite2D', name: 'A' } },
      {
        texture: 'SubResource("sheet")',
      }
    );
    const render = (...names: string[]) => (
      <HierarchyProvider value={value}>
        <SceneStack scene={scene} loader={loader} workspace="2d">
          <Uploads>
            {names.map((name) => (
              <Sprite2D
                key={name}
                node={{ rawProperties: {}, name, type: 'Sprite2D', children: [], properties }}
              />
            ))}
          </Uploads>
        </SceneStack>
      </HierarchyProvider>
    );
    const root = await ReactThreeTestRenderer.create(render('A'));
    await vi.waitFor(() => expect(worker.held).toHaveLength(1));
    revision++;
    await root.update(render('A', 'B'));
    await act(async () => worker.respond());
    await vi.waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[1]!.texture).toBe(pending[0]!.texture);
    const texture = pending[1]!.texture as THREE.DataTexture;
    const data = texture.image.data!;
    const now = performance.now();
    const owner = jobs.upload(data.buffer, data.byteLength, now, now)!;
    await act(async () => pending.forEach((entry) => entry.finish(true)));
    await vi.waitFor(() => expect(root.scene.findAllByType('Mesh')).toHaveLength(2));
    revision++;
    await root.update(render('B'));
    jobs.begin(4);
    jobs.sample(owner);
    jobs.drawn(revision);
    await root.unmount();
    resetProceduralTextures();
    expect(jobs.recorder.snapshot().jobs[0]!.deliveries).toMatchObject([
      { revision: 1, firstFrame: null, staleMs: expect.any(Number), uploads: 1 },
      { revision: 2, firstFrame: 4, frameRevision: 3, staleMs: null, uploads: 0, uploadDelivery: 0 },
    ]);
  });

  it.each(['reference', 'pixels'])(
    'keeps the draw across fresh sampler tables until the %s change',
    async (change) => {
      resetProceduralTextures();
      await loadWorkerJobs();
      const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
      queue.needsTiling = (texture) => (texture.image as { width: number }).width === 8;
      const render = (texture: THREE.Texture, seed = 1, name = 'tint') => (
        <Uploads>{slotOf(sampledShader(seed, name), 0, texture)}</Uploads>
      );
      await loadCanvasShaderDraw();
      const renderer = await ReactThreeTestRenderer.create(render(TEXTURE));
      const active = () => pending.filter((upload) => !upload.cancelled);
      await vi.waitFor(() => expect(active()).toHaveLength(1));
      await act(async () => active()[0]!.finish(true));
      await vi.waitFor(() => expect(drawn(renderer)).toEqual(['Object3D:']));
      const first = renderer.scene.children[0]!.instance;
      const next = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
      await renderer.update(render(next));
      const uploading = active()[0];
      await renderer.update(render(next));
      expect(drawn(renderer)).toEqual(['Object3D:']);
      expect(renderer.scene.children[0]!.instance).toBe(first);
      expect(active()[0]).toBe(uploading);
      if (change === 'reference') await renderer.update(render(next, 1, 'newTint'));
      else await renderer.update(render(next, 2));
      await vi.waitFor(() => expect(uploading!.cancelled).toBe(true));
      expect(drawn(renderer)).toEqual([]);
      await renderer.unmount();
      resetProceduralTextures();
    }
  );

  it.each(['normal', 'specular', 'red', 'green', 'blue', 'shininess'])(
    'keeps the last draw with its own sheet and maps while an edit of the %s uploads',
    async (change) => {
      resetProceduralTextures();
      await loadWorkerJobs();
      const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
      queue.needsTiling = (texture) => (texture.image as { width: number }).width === 8;
      const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
      const shader = parseShader('maps');
      const render = (sheet: THREE.Texture, edit = '') => {
        const canvas = loadedValue(
          TEXTURE_2D,
          'SubResource("canvas")',
          `
[sub_resource type="Gradient" id="gradient"]

[sub_resource type="GradientTexture1D" id="map"]
gradient = SubResource("gradient")
width = ${edit === 'normal' || edit === 'specular' ? 32 : 16}

[sub_resource type="CanvasTexture" id="canvas"]
${change === 'specular' ? '' : 'normal_texture = SubResource("map")'}
${change === 'normal' ? '' : 'specular_texture = SubResource("map")'}
specular_color = Color(${edit === 'red' ? 0 : 1}, ${edit === 'green' ? 0 : 1}, ${edit === 'blue' ? 0 : 1}, 1)
specular_shininess = ${edit === 'shininess' ? 0.5 : 1}
`
        );
        if (canvas.form !== 'canvas') throw Error('expected a CanvasTexture');
        return (
          <Uploads>{slotOf(shader, 0, sheet, { sampler: SAMPLER, slot: canvas.canvasTexture })}</Uploads>
        );
      };
      const renderer = await mountTiled(render(TEXTURE));
      await finishLinks();
      await act(async () => pending.at(-1)!.finish(true));
      const first = renderer.scene.children[0]!.instance;
      const next = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
      await renderer.update(render(next));
      const count = pending.length;
      const upload = pending.at(-1)!;
      await renderer.update(render(next));
      expect(renderer.scene.children[0]?.instance).toBe(first);
      expect(pending).toHaveLength(count);
      expect(upload.cancelled).toBe(false);
      const shownMaps = bind.mock.lastCall![2]!;
      bind.mockClear();
      await renderer.update(render(next, change));
      await finishLinks();
      expect(upload.cancelled).toBe(true);
      expect(drawn(renderer)).toEqual(['Object3D:']);
      expect(renderer.scene.children[0]!.instance).toBe(first);
      expect(bind).not.toHaveBeenCalled();
      await act(async () => pending.at(-1)!.finish(true));
      expect(drawn(renderer)).toEqual(['Object3D:']);
      expect(renderer.scene.children[0]!.instance).not.toBe(first);
      expect(bind).toHaveBeenLastCalledWith(topDownTexture(next), expect.anything(), expect.anything(), null);
      expect(bind.mock.lastCall![2]).not.toEqual(shownMaps);
      await renderer.unmount();
      expect(pending.every((entry) => entry.cancelled)).toBe(true);
      resetProceduralTextures();
    }
  );

  it.each(['reveal', 'reparse', 'unmount', 'material change'] as const)(
    'keeps the original job pair through a partial upload until %s',
    async (end) => {
      await loadCanvasShaderDraw();
      let revision = 1;
      const jobs = new JobRecorder(() => revision).view();
      const value = { sceneGraph: null, panelId: 'tiled', jobs };
      const source: AtlasSourceModel = {
        texture: tileTextureAt('SubResource("tiles")'),
        margins: { x: 0, y: 0 },
        separation: { x: 0, y: 0 },
        textureRegionSize: { x: 4, y: 4 },
        usesTexturePadding: true,
        tiles: new Map(),
      };
      const { wrapper: Uploads, pending } = fakeTiledUploads();
      function Layer({ texture, shader }: { texture: THREE.Texture; shader: ShaderText }) {
        const atlas = useAtlasOfImage({ texture, textureOwner: source.texture! }, source);
        return typeof atlas === 'string' ? null : slotOf(shader, 0, atlas);
      }
      const shader = parseShader('open');
      const render = (texture: THREE.Texture, material = shader) => (
        <HierarchyProvider value={value}>
          <Uploads>
            <Layer texture={texture} shader={material} />
          </Uploads>
        </HierarchyProvider>
      );
      const band = (index: number) => {
        const pixels = (pending[index]!.texture as THREE.DataTexture).image.data!;
        const now = performance.now();
        return jobs.upload(pixels.buffer, 6 * 4, now, now)!;
      };
      const first = noiseSheet(jobs);
      const renderer = await ReactThreeTestRenderer.create(render(first.sheet));
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      const held = band(0);
      await act(async () => pending[0]!.finish(true));
      await vi.waitFor(() => expect(drawn(renderer)).toEqual(['Object3D:']));
      const original = renderer.scene.children[0]!.instance;
      revision++;
      const next = noiseSheet(jobs);
      await renderer.update(render(next.sheet));
      first.drop();
      await vi.waitFor(() => expect(pending).toHaveLength(2));
      const replacement = band(1);
      revision++;
      if (end === 'reparse') {
        await renderer.update(render(next.sheet, parseShader('comment')));
        expect(renderer.scene.children[0]?.instance).toBe(original);
        expect(pending).toHaveLength(2);
      }
      expect(jobs.recorder.snapshot().summary).toMatchObject({ discarded: 0, uploads: 2 });
      if (end === 'reveal' || end === 'reparse') {
        jobs.begin(7);
        jobs.sample(held);
        jobs.drawn(revision);
        const { jobs: trace } = jobs.recorder.snapshot();
        expect(trace.map((job) => job.deliveries)).toMatchObject([
          [
            {
              firstFrame: 7,
              revision: 1,
              frameRevision: 3,
              frameSource: 'padded-atlas',
              frameJob: trace[1]!.id,
              uploads: 0,
            },
          ],
          [{ firstFrame: 7, revision: 1, frameRevision: 3, uploads: 1 }],
          [{ firstFrame: null }],
          [{ firstFrame: null }],
        ]);
        await act(async () => pending[1]!.finish(true));
        jobs.begin(8);
        jobs.sample(replacement);
        jobs.drawn(revision);
        expect(jobs.recorder.snapshot().jobs.map((job) => job.deliveries[0]!.firstFrame)).toEqual([
          7, 7, 8, 8,
        ]);
      } else if (end === 'material change') {
        await renderer.update(render(next.sheet, parseShader('uniform', '0.25')));
        expect(drawn(renderer)).toEqual([]);
        expect(jobs.recorder.snapshot().summary.discarded).toBe(2);
      }
      await renderer.unmount();
      next.drop();
      await Promise.resolve();
      expect(jobs.recorder.snapshot().summary.discarded).toBe(
        end === 'unmount' || end === 'material change' ? 4 : 0
      );
    }
  );

  it('cancels an unfinished link on a shader save even if the texture has already arrived', async () => {
    const { wrapper: Uploads, pending } = fakeTiledUploads();
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    const render = (code: string) => <Uploads>{slotOf(shaderOf(code))}</Uploads>;
    const renderer = await mountTiled(render(COMPILED));
    expect(pending).toHaveLength(1);
    await act(async () => {
      pending[0]!.finish(true);
      await vi.advanceTimersToNextTimerAsync();
    });
    expect(bind).not.toHaveBeenCalled();
    expect(drawn(renderer)).toEqual([]);
    await renderer.update(render(COMPILED.replace('1.0', '0.25')));
    expect(pending[0]!.cancelled).toBe(true);
    expect(pending).toHaveLength(2);
    await finishLinks();
    expect(drawn(renderer)).toEqual([]);
    await act(async () => {
      pending[1]!.finish(true);
    });
    expect(drawn(renderer)).toEqual(['Object3D:']);
    expect(new Set(bind.mock.contexts).size).toBe(1);
    await renderer.unmount();
  });

  it('keeps a changing command list off screen until the bound copy has every row', async () => {
    const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
    queue.needsTiling = (texture) => (texture.image as { width: number }).width === 8;
    const shader = shaderOf(COMPILED);
    const render = (x: number, source = TEXTURE) => <Uploads>{slotOf(shader, x, source)}</Uploads>;
    const renderer = await mountTiled(render(0));
    expect(drawn(renderer)).toEqual([]);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.texture).not.toBe(TEXTURE);
    expect(pending[0]!.texture.flipY).toBe(false);
    await renderer.update(render(2));
    expect(pending).toHaveLength(1);
    const edit = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
    await renderer.update(render(3, edit));
    await finishLinks();
    expect(pending[0]!.cancelled).toBe(true);
    expect(pending).toHaveLength(2);
    await act(async () => {
      pending[0]!.finish(true);
    });
    expect(drawn(renderer)).toEqual([]);
    await act(async () => {
      pending[1]!.finish(true);
    });
    expect(drawn(renderer)).toEqual(['Object3D:']);
    await renderer.update(render(1, edit));
    expect(pending).toHaveLength(2);
    expect(drawn(renderer)).toEqual(['Object3D:']);
    await renderer.unmount();
  });

  it('keeps the last complete sheet bound through two saves and releases it after the swap', async () => {
    const bind = vi.spyOn(CanvasTextureBinding.prototype, 'bind');
    const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
    queue.needsTiling = (texture) => (texture.image as { width: number }).width === 8;
    const shader = shaderOf(COMPILED);
    const render = (source: THREE.DataTexture) => <Uploads>{slotOf(shader, 0, source)}</Uploads>;
    const renderer = await mountTiled(render(TEXTURE));
    await finishLinks();
    await act(async () => {
      pending[0]!.finish(true);
    });
    const binding = bind.mock.contexts.find((value) => value instanceof CanvasTextureBinding);
    if (!(binding instanceof CanvasTextureBinding)) throw Error('No canvas texture binding');
    const first = pending[0]!.texture;
    const disposed = vi.fn();
    first.addEventListener('dispose', disposed);
    expect(binding.boundTextures[0]).toBe(first);
    const next = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
    const resized = new THREE.DataTexture(new Uint8Array(8 * 3 * 4), 8, 3);
    await renderer.update(render(next));
    await renderer.update(render(resized));
    expect(pending[1]!.cancelled).toBe(true);
    expect(drawn(renderer)).toEqual(['Object3D:']);
    expect(binding.boundTextures[0]).toBe(first);
    expect(disposed).not.toHaveBeenCalled();
    await act(async () => {
      pending[2]!.finish(true);
    });
    expect(binding.boundTextures[0]).toBe(pending[2]!.texture);
    expect(disposed).toHaveBeenCalledOnce();
    await renderer.unmount();
    expect(binding.boundTextures).toHaveLength(0);
  });

  it.each(['replacement', 'unmount', 'revert', 'shader change'] as const)(
    'pins a shared procedural source against eviction through a superseded upload until %s',
    async (end) => {
      resetProceduralTextures();
      const { wrapper: Uploads, pending } = fakeTiledUploads();
      const direct = end === 'replacement' || end === 'unmount';
      const owner = {};
      const input = (name: string) => {
        const texture = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
        texture.flipY = direct;
        if (direct) cacheProceduralTexture(name, texture);
        else proceduralTexture(owner, name, () => texture);
        return { status: 'ready' as const, key: direct ? name : proceduralTextureKey(owner, name), texture };
      };
      const shader = parseShader('open');
      function Layer({ slot, edit }: { slot: ReturnType<typeof input>; edit: boolean }) {
        const { texture } = useProceduralTexture(slot);
        return slotOf(edit ? parseShader('edit', '0.25') : shader, 0, texture!);
      }
      const render = (slot: ReturnType<typeof input>, edit = false) => (
        <StrictMode>
          <Uploads>
            <Layer slot={slot} edit={edit} />
            <Layer slot={slot} edit={edit} />
          </Uploads>
        </StrictMode>
      );
      const active = () => pending.filter((upload) => !upload.cancelled);
      const finish = async (layer: number) => act(async () => active()[layer]!.finish(true));
      const first = input('A');
      const renderer = await mountTiled(render(first));
      await finishLinks();
      await finish(0);
      await finish(1);
      const original = vi.spyOn(first.texture, 'dispose');
      const sampler = vi.spyOn(active()[0]!.texture, 'dispose');
      const second = input('B');
      await renderer.update(render(second));
      const superseded = active()[0]!;
      const third = input('C');
      await renderer.update(render(third));
      expect(superseded.cancelled).toBe(true);
      await act(async () => superseded.finish(true));
      const overflow = () => {
        for (let i = 0; i < 64; i++) proceduralTexture({}, 'other', () => new THREE.Texture());
      };
      overflow();
      expect(cachedProceduralTexture(second.key)).toBeUndefined();
      expect(cachedProceduralTexture(first.key)).toBe(first.texture);
      expect(cachedProceduralTexture(third.key)).toBe(third.texture);
      expect(drawn(renderer)).toEqual(['Object3D:', 'Object3D:']);
      expect(sampler).not.toHaveBeenCalled();
      if (end === 'replacement') {
        await finish(0);
        overflow();
        expect(original).not.toHaveBeenCalled();
        expect(sampler).not.toHaveBeenCalled();
        await finish(1);
      } else if (end === 'revert') {
        await renderer.update(render(first));
        await finish(0);
        await finish(1);
        expect(sampler).not.toHaveBeenCalled();
      } else if (end === 'shader change') {
        await renderer.update(render(third, true));
        expect(drawn(renderer)).toEqual([]);
      }
      if (end === 'replacement' || end === 'shader change') {
        overflow();
        expect(original).toHaveBeenCalledOnce();
        expect(sampler).toHaveBeenCalledOnce();
      }
      await renderer.unmount();
      overflow();
      expect(original).toHaveBeenCalledOnce();
      expect(sampler).toHaveBeenCalledOnce();
      expect(cachedProceduralTexture(third.key)).toBeUndefined();
      resetProceduralTextures();
    }
  );

  it.each(['replacement', 'unmount', 'revert', 'source change'] as const)(
    'keeps the padded source and its sampler through two layers of tiled uploads until %s',
    async (end) => {
      const { wrapper: Uploads, queue, pending } = fakeTiledUploads();
      queue.needsTiling = (texture) => (texture.image as { width: number }).width === 10;
      const shader = shaderOf(COMPILED);
      const source: AtlasSourceModel = {
        texture: tileTextureAt('SubResource("tiles")'),
        margins: { x: 0, y: 0 },
        separation: { x: 0, y: 0 },
        textureRegionSize: { x: 8, y: 4 },
        usesTexturePadding: true,
        tiles: new Map(),
      };
      const run = vi.spyOn(inThreadJobRunner, 'run').mockImplementation(async () => ({
        data: new Uint8Array(10 * 6 * 4),
        width: 10,
        height: 6,
      }));
      let copy: THREE.Texture;
      function Layer({ texture, model }: { texture: THREE.Texture; model: AtlasSourceModel }) {
        const atlas = useAtlasOfImage({ texture, textureOwner: model.texture! }, model);
        if (typeof atlas === 'string') return null;
        copy = atlas;
        return slotOf(shader, 0, atlas);
      }
      const render = (texture: THREE.Texture, model = source) => (
        <StrictMode>
          <Uploads>
            <Layer texture={texture} model={model} />
            <Layer texture={texture} model={model} />
          </Uploads>
        </StrictMode>
      );
      const active = () => pending.filter((upload) => !upload.cancelled);
      const finish = async (layer: number) => act(async () => active()[layer]!.finish(true));
      const renderer = await mountTiled(render(TEXTURE));
      await finishLinks(); // The deferred padding job mounts the slots.
      await finishLinks(); // The slots link their draws.
      await finish(0);
      await finish(1);
      const original = vi.spyOn(copy!, 'dispose');
      const first = active()[0]!.texture;
      expect(active()[1]!.texture).toBe(first);
      const sampler = vi.spyOn(first, 'dispose');
      await renderer.update(render(new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4)));
      await finishLinks();
      expect(run).toHaveBeenCalledTimes(2);
      expect(active()).toHaveLength(2);
      expect(drawn(renderer)).toEqual(['Object3D:', 'Object3D:']);
      expect(original).not.toHaveBeenCalled();
      expect(sampler).not.toHaveBeenCalled();
      const replacement = vi.spyOn(copy!, 'dispose');
      const nextSampler = vi.spyOn(active()[0]!.texture, 'dispose');
      if (end === 'replacement') {
        await finish(0);
        expect(original).not.toHaveBeenCalled();
        expect(sampler).not.toHaveBeenCalled();
        await finish(1);
        expect(original).toHaveBeenCalledOnce();
        expect(sampler).toHaveBeenCalledOnce();
        expect(replacement).not.toHaveBeenCalled();
        expect(nextSampler).not.toHaveBeenCalled();
      } else if (end === 'revert') {
        await renderer.update(render(TEXTURE));
        await finishLinks();
        expect(run).toHaveBeenCalledTimes(2);
        expect(active()[0]!.texture).toBe(first);
        await finish(0);
        await finish(1);
        expect(replacement).toHaveBeenCalledOnce();
        expect(nextSampler).toHaveBeenCalledOnce();
        expect(original).not.toHaveBeenCalled();
        expect(sampler).not.toHaveBeenCalled();
      } else if (end === 'source change') {
        const other = { ...source, texture: tileTextureAt('SubResource("other")') };
        await renderer.update(render(TEXTURE.clone(), other));
        expect(drawn(renderer)).toEqual([]);
        expect(active()).toHaveLength(0);
        expect(original).toHaveBeenCalledOnce();
        expect(sampler).toHaveBeenCalledOnce();
      }
      await renderer.unmount();
      expect(original).toHaveBeenCalledOnce();
      expect(sampler).toHaveBeenCalledOnce();
      expect(replacement).toHaveBeenCalledOnce();
      expect(nextSampler).toHaveBeenCalledOnce();
      expect(active()).toHaveLength(0);
    }
  );

  // Three's node handler, not the module: another file in the worker may have loaded the module already.
  it('draws nothing while the translator loads', async () => {
    nodesHandler.state = 'loading';
    const renderer = await renderSlot('shader_type canvas_item;\n');
    await settle();

    expect(drawn(renderer)).toEqual([]);
  });

  it("draws Godot's default canvas shader for a shader the translator refuses", async () => {
    vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const renderer = await renderSlot(REFUSED);
    await settle();

    expect(drawn(renderer)).toEqual(['Object3D:']);
  });

  it('draws the shader mesh for a shader the translator compiles', async () => {
    const renderer = await renderSlot(COMPILED);
    await settle();

    expect(drawn(renderer)).toEqual(['Object3D:']);
  });

  it('keeps its draw for commands of the same layout, as the next frame of an animation gives', async () => {
    const shader = shaderOf(COMPILED);
    const renderer = await ReactThreeTestRenderer.create(slotOf(shader));
    await settle();
    const first = renderer.scene.children[0]!.instance;

    await renderer.update(slotOf(shader, 3));
    await settle();

    expect(renderer.scene.children[0]!.instance).toBe(first);
  });

  it('keeps a memoised shader and draw across effect replays and frees both on a file edit', async () => {
    const warm = await renderSlot(COMPILED);
    await settle();
    await warm.unmount();
    const materials = vi.spyOn(THREE.Material.prototype, 'dispose');
    const geometries = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const shown = (code: string) => <StrictMode>{slotOf(shaderOf(code))}</StrictMode>;
    const view = await ReactThreeTestRenderer.create(shown(COMPILED));
    await settle();
    const batch = () => view.scene.children[0]!.instance.children[0] as THREE.Mesh;
    const first = batch();
    const counts = (mesh: THREE.Mesh) => [
      materials.mock.contexts.filter((material) => material === mesh.material).length,
      geometries.mock.contexts.filter((geometry) => geometry === mesh.geometry).length,
    ];
    expect(counts(first)).toEqual([0, 0]);
    await view.update(shown(COMPILED.replace('1.0', '0.5')));
    await settle();
    expect(counts(first)).toEqual([1, 1]);
    const edited = batch();
    expect(counts(edited)).toEqual([0, 0]);
    await view.unmount();
    await settle();
    expect(counts(edited)).toEqual([1, 1]);
  });

  describe('instance uniforms', () => {
    const TINTED =
      'shader_type canvas_item;\ninstance uniform float strength = 1.0;\nvoid fragment() { COLOR = vec4(strength); }\n';

    /** The word `instance_uniforms_ofs` of each slot's first record, word 27, the fourth of attrib_G. */
    function instanceUniformsWords(renderer: Awaited<ReturnType<typeof renderSlot>>): number[] {
      const words: number[] = [];
      renderer.scene.instance.traverse((object) => {
        const attribute = (object as THREE.Mesh).geometry?.getAttribute('attrib_G') as
          THREE.InterleavedBufferAttribute | undefined;
        if (attribute) words.push(attribute.getW(0));
      });
      return words;
    }

    const instanceUniformsWord = (renderer: Awaited<ReturnType<typeof renderSlot>>) =>
      instanceUniformsWords(renderer)[0] ?? Number.NaN;

    /** Renders `slot` in a canvas and runs the record writes the canvas runs before it draws. */
    async function drawnSlot(slot: ReactNode) {
      const steps = createCanvasFrameSteps();
      const renderer = await ReactThreeTestRenderer.create(
        <CanvasFrameStepsProvider steps={steps}>{slot}</CanvasFrameStepsProvider>
      );
      await settle();
      for (const write of steps.recordWriters) write();
      return renderer;
    }

    /** Hands out the test canvas's WebGL context, whose buffer the slots allocate in. */
    function ContextProbe({ into }: { into: { current: WebGL2RenderingContext | null } }) {
      into.current = useThree((state) => state.gl).getContext() as WebGL2RenderingContext;
      return null;
    }

    it("writes the item's slots of the global buffer in its record, holding the item's value", async () => {
      const context = { current: null as WebGL2RenderingContext | null };
      const renderer = await drawnSlot(
        <CanvasItemInstanceValues values={{ strength: '0.25' }}>
          <ContextProbe into={context} />
          {slotOf(shaderOf(TINTED))}
        </CanvasItemInstanceValues>
      );
      const words = globalShaderUniformsOf(context.current!).words;

      expect(new Float32Array(words.buffer, instanceUniformsWord(renderer) * 16, 1)[0]).toBe(0.25);
    });

    it("shares one canvas item's slots between its shader draws, as Godot gives an item one allocation", async () => {
      const renderer = await drawnSlot(
        <CanvasItemInstanceValues values={{ strength: '0.25' }}>
          {slotOf(shaderOf(TINTED))}
          {slotOf(shaderOf(TINTED), 3)}
        </CanvasItemInstanceValues>
      );
      const [first, second] = instanceUniformsWords(renderer);

      expect(second).toBe(first);
    });

    it('gives each draw outside a canvas item slots of its own (edge case)', async () => {
      const renderer = await drawnSlot(
        <>
          {slotOf(shaderOf(TINTED))}
          {slotOf(shaderOf(TINTED), 3)}
        </>
      );
      const [first, second] = instanceUniformsWords(renderer);

      expect(second).not.toBe(first);
    });

    it('writes no slots for a shader with no instance uniforms', async () => {
      const renderer = await drawnSlot(slotOf(shaderOf(COMPILED)));

      expect(instanceUniformsWord(renderer)).toBe(0xffffffff);
    });
  });
});
