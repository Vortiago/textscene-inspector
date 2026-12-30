import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as logger from '@textscene/utils/logger';
import type { ShaderText } from '../../resources/materials/shadermaterial/types';
import { referenceIn } from '../../resources/reading/scopedReference.testkit';
import { samplerReferences } from '../shaderTextures/shaderTextures';
import { DEFAULT_CANVAS_MAPS, GODOT_CANVAS_TEXTURE_STATE } from '../../shaders/canvas/canvasTexture';
import { canvasInstances } from '../../shaders/canvas/canvasMultiMesh';
import { batchRecordsOf } from '../../shaders/canvas/canvasInstance';
import { GODOT_SAMPLING } from '../../shaders/uniforms/samplerState';
import { holdUntilReleased } from '../useDisposeOnRelease';
import {
  canvasShaderInputs,
  sameCanvasSamplers,
  canvasShaderOf,
  canvasLinkSteps,
  holdCanvasViews,
  disposeCanvasShader,
  canvasShaderDraw,
  warnOnTranslatorFault,
  type CanvasShader,
} from './canvasShaderDraw';
import type { CanvasShaderCommand } from './canvasCommands';
import { DEFAULT_LIGHT_CULL_KEY, directionalLightCullKey } from '../lighting2d/lightCullKey';
import type { CanvasLightRows } from '../lighting2d/lightRows';
import { TemplateShadows } from '../lighting2d/templateShadows';
import type { CanvasLightDeclaration } from '../lighting2d/itemLightList';
import { type CanvasLightRow } from '../../shaders/canvas/canvasLights';
import type { CanvasDraw, CanvasVariant } from '../../shaders/canvas/transpileCanvas';
import { FAKE_GL, fakeCanvasRenderer, MAX_ANISOTROPY_PARAMETER } from '../testing/fakeCanvasRenderer';
import { DrawHooks } from '../../shaders/template/templateUniforms';
import type { CanvasSdfRead } from '../../shaders/canvas/sdfShape';
import { placeholderOf } from '../../shaders/template/placeholderTextures';
import { canvasFrameOf, markCanvasFrame } from '../canvasFrame';
import { setup as animatedSetup } from '../../resources/textures/animatedtexture/animatedTexture.testkit';
import { cpuOnlyRenderer } from '../frameProfile/frameProfile.testkit';
import { startFrameCount } from '../frameProfile/frameProfile';
import { JobRecorder } from '../frameProfile/jobRecorder';
import { holdDecalTexture, releaseDecalTexture, updateDecalAtlas } from '../../nodes/3d/decal/decalAtlas';

vi.mock('../canvasFrame', async (importOriginal) => {
  const canvasFrame = await importOriginal<typeof import('../canvasFrame')>();
  return { ...canvasFrame, canvasFrameOf: vi.fn(canvasFrame.canvasFrameOf) };
});

const VALID = 'shader_type canvas_item;\nvoid fragment() { COLOR = vec4(UV, 0.5, 1.0); }\n';
const INVALID = 'shader_type canvas_item;\nvoid fragment() { COLOR = 1; }\n';

function shaderOf(code: string): ShaderText {
  return { code, file: 'res://shader.gdshader', parameters: {}, textures: {} };
}

function itemOf(code = VALID) {
  const compiled: CanvasShader = canvasShaderOf(shaderOf(code), {});
  if (!('item' in compiled)) throw new Error(`expected a compiled canvas shader, got ${compiled.refusal}`);
  return compiled.item;
}

/** A context whose uniform blocks hold 64 KiB, so a render takes Godot's 256 lights. */
const context = { MAX_UNIFORM_BLOCK_SIZE: 0x8a30, getParameter: () => 65_536 };

const gl = {
  getRenderTarget: () => null,
  getDrawingBufferSize: (size: THREE.Vector2) => size.set(64, 32),
  getContext: () => context,
  info: { render: { frame: 0 } },
  renderLists: { get: () => ({ transparent: [], sort: () => {} }) },
} as unknown as THREE.WebGLRenderer;

const RECT = { x: 0, y: 0, w: 8, h: 4 };
const RECT_COMMAND: CanvasShaderCommand = {
  kind: 'rect',
  region: { rect: RECT, source: RECT, clipUv: false },
  modulate: { r: 1, g: 1, b: 1, a: 1 },
};

type SingleMeshCommand = Extract<CanvasShaderCommand, { kind: 'mesh' }>;

function meshCommand(primitive: 'triangles' | 'points' = 'triangles'): SingleMeshCommand {
  return {
    kind: 'mesh',
    arrays: {
      primitive,
      indices: [0, 1, 2],
      points: [
        { x: 0, y: 0 },
        { x: 8, y: 0 },
        { x: 0, y: 4 },
      ],
      colors: [],
      uvs: [],
    },
  };
}

const WHITE = { r: 1, g: 1, b: 1, a: 1 };

const TEXTURE = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);

/** A canvas that draws no SDF. */
const NO_SDF = { texture: null, oversize: 1 };

function drawOf(
  commands: readonly CanvasShaderCommand[] = [RECT_COMMAND],
  item = itemOf(),
  firstOrder = 0,
  sdf: CanvasSdfRead = NO_SDF
) {
  const sampling = {
    maps: DEFAULT_CANVAS_MAPS,
    textureState: GODOT_CANVAS_TEXTURE_STATE,
    sampling: GODOT_SAMPLING,
    sdf,
    snapsVerticesToPixel: false,
  };
  const draw = canvasShaderDraw(gl, item, sampling, commands);
  draw.setFirstOrder(firstOrder);
  draw.setSource(TEXTURE, commands);
  return draw;
}

function rectWorldLanes(batch: THREE.Object3D, index = 0): number[] {
  const { data } = (batch as THREE.Mesh).geometry.getAttribute(
    'attrib_A'
  ) as THREE.InterleavedBufferAttribute;
  return Array.from(data.array.slice(index * data.stride, index * data.stride + 6) as Float32Array);
}

afterEach(() => vi.restoreAllMocks());

describe('canvasShaderOf', () => {
  it('compares sampler arrays by scoped addresses without keeping resource tables', () => {
    const inputs = (path: string, local = false) => {
      const ref = referenceIn('ExtResource("sheet")', [{ id: 'sheet', type: 'Texture2D', path }], [], local);
      Object.assign(ref.resources, { cycle: ref });
      return canvasShaderInputs({ ...shaderOf(VALID), textures: { images: [null, ref] } }, samplerReferences);
    };
    const first = inputs('res://ink.tres');
    expect(JSON.stringify(first)).toContain('res://ink.tres');
    expect(inputs('res://ink.tres')).toEqual(first);
    expect(inputs('res://paper.tres')).not.toEqual(first);
    expect(inputs('res://ink.tres', true)).not.toEqual(first);
  });

  it('checks actual sampler bindings by name, order and texture identity', () => {
    const first = TEXTURE.clone();
    const other = TEXTURE.clone();
    first.userData.cycle = first;
    other.userData.cycle = other;
    const bindings = { images: [null, first] };
    expect(sameCanvasSamplers({ ...bindings, ink: other }, { ink: other, ...bindings })).toBe(true);
    expect(sameCanvasSamplers({ ink: first }, { ink: [first] })).toBe(false);
    expect(sameCanvasSamplers(bindings, { images: [null, first] })).toBe(true);
    expect(sameCanvasSamplers(bindings, { images: [null, other] })).toBe(false);
    expect(sameCanvasSamplers(bindings, { images: [first, null] })).toBe(false);
    expect(sameCanvasSamplers(bindings, { layers: [null, first] })).toBe(false);
    expect(sameCanvasSamplers(bindings, {})).toBe(false);
  });

  it('keeps scalar and indexed sampler addresses distinct, including empty positions', () => {
    const image = referenceIn('SubResource("image")', [], []);
    const inputs = (textures: ShaderText['textures']) =>
      canvasShaderInputs({ ...shaderOf(VALID), textures }, samplerReferences);
    const first = inputs({ toString: image, ink: [null, image] });
    expect(inputs({ ink: [null, image], toString: image })).toEqual(first);
    expect(inputs({ ink: [image, null], toString: image })).not.toEqual(first);
    expect(inputs({ ink: [null, image], toString: [image] })).not.toEqual(first);
  });

  it('links each requested variant once per stage before emitting the draw', () => {
    const shader = canvasShaderOf(shaderOf(VALID), {});
    if ('refusal' in shader) throw new Error(shader.refusal);
    const prepare = vi.spyOn(shader, 'prepare');
    const commands = [RECT_COMMAND, meshCommand('points'), meshCommand(), RECT_COMMAND];
    const steps = canvasLinkSteps(shader, commands);
    expect(prepare).not.toHaveBeenCalled();
    for (const step of steps) step();
    expect(prepare.mock.calls).toEqual([
      ['quad', 'vertex'],
      ['quad', 'fragment'],
      ['attributes_points', 'vertex'],
      ['attributes_points', 'fragment'],
      ['attributes', 'vertex'],
      ['attributes', 'fragment'],
    ]);
    const draw = drawOf(commands, shader.item);
    expect(canvasLinkSteps(shader, commands)).toHaveLength(0);
    draw.dispose();
    shader.dispose();
  });

  it('holds the same raw maps and sRGB diffuse for upload as for drawing on a linear target', () => {
    const bound = {
      maps: { ...DEFAULT_CANVAS_MAPS, normal: TEXTURE, specular: TEXTURE },
      textureState: { ...GODOT_CANVAS_TEXTURE_STATE, usesLinearColors: true },
      sampling: GODOT_SAMPLING,
      sdf: NO_SDF,
      snapsVerticesToPixel: false,
    };
    const item = itemOf();
    const commands = [RECT_COMMAND];
    const held = holdCanvasViews(item, bound, commands, TEXTURE, [TEXTURE]);
    expect(held.textures).toHaveLength(2);
    const draw = canvasShaderDraw(gl, item, bound, commands);
    draw.setSource(TEXTURE, commands);
    const { textures } = item.draw('quad');
    expect(textures.get('color_texture')!.value).toBe(held.textures[0]);
    expect(textures.get('normal_texture')!.value).toBe(held.textures[1]);
    expect(textures.get('specular_texture')!.value).toBe(held.textures[1]);
    held.release();
    draw.dispose();
    disposeCanvasShader(item);
  });

  it('gives the item of a valid canvas_item shader', () => {
    expect(canvasShaderOf(shaderOf(VALID), {})).toHaveProperty('item');
  });

  it('keeps the shader and geometry through a replay and releases each once', async () => {
    const shader = canvasShaderOf(shaderOf(VALID), {});
    if ('refusal' in shader) throw new Error(shader.refusal);
    const draw = drawOf([RECT_COMMAND], shader.item);
    const material = vi.fn();
    const geometry = vi.fn();
    shader.item.draw('quad').material.addEventListener('dispose', material);
    (draw.object.children[0] as THREE.Mesh).geometry.addEventListener('dispose', geometry);
    const hold = () => [holdUntilReleased(shader), holdUntilReleased(draw)];
    for (const release of hold()) release();
    const replay = hold();
    await Promise.resolve();
    expect([material.mock.calls.length, geometry.mock.calls.length]).toEqual([0, 0]);
    for (const release of replay) release();
    await Promise.resolve();
    expect([material.mock.calls.length, geometry.mock.calls.length]).toEqual([1, 1]);
  });

  it('refuses a shader Godot does not compile, with a [material] message', () => {
    const compiled = canvasShaderOf(shaderOf(INVALID), {});

    expect('refusal' in compiled && compiled.refusal).toMatch(/^\[material\] /);
  });
});

describe('canvasShaderDraw', () => {
  it('draws a run of rects as one batch and each mesh as its own, in command order', () => {
    const { object } = drawOf([RECT_COMMAND, RECT_COMMAND, meshCommand(), RECT_COMMAND]);

    expect(object.children.map((batch) => [batch.type, batch.renderOrder])).toEqual([
      ['Mesh', 0],
      ['Mesh', 1],
      ['Mesh', 2],
    ]);
    expect(((object.children[0] as THREE.Mesh).geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(
      2
    );
  });

  it('starts the batches at the first order it is given', () => {
    const { object } = drawOf([RECT_COMMAND, meshCommand()], itemOf(), 5);

    expect(object.children.map((batch) => batch.renderOrder)).toEqual([5, 6]);
  });

  it("holds its batches in no Group, so the canvas item's group keeps deciding three's group order", () => {
    const { object } = drawOf();

    expect((object as THREE.Group).isGroup).toBeUndefined();
  });

  it('draws a mesh of points through the points variant', () => {
    const { object } = drawOf([meshCommand('points')]);

    expect(object.children[0]).toBeInstanceOf(THREE.Points);
  });

  it('keeps one box across the sources of a rect batch', () => {
    const draw = drawOf();
    const geometry = (draw.object.children[0] as THREE.Mesh).geometry;
    const box = geometry.boundingBox;
    draw.setSource(TEXTURE, [RECT_COMMAND]);

    expect(geometry.boundingBox).toBe(box);
  });

  /** Whether a camera of the 64 by 32 view around the origin draws each batch of `object` at `x`. */
  function drawnAt(object: THREE.Object3D, x: number): boolean[] {
    const camera = new THREE.OrthographicCamera(-32, 32, 16, -16);
    camera.updateMatrixWorld();
    object.position.x = x;
    object.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    );
    return object.children.map((batch) => batch.frustumCulled && frustum.intersectsObject(batch));
  }

  it('draws a batch whose item rect meets the view', () => {
    expect(drawnAt(drawOf([RECT_COMMAND, meshCommand()]).object, 0)).toEqual([true, true]);
  });

  it("culls a batch whose item rect misses the view, as Godot culls the item's rect", () => {
    expect(drawnAt(drawOf([RECT_COMMAND, meshCommand()]).object, 1000)).toEqual([false, false]);
  });

  it("reads the texel size of the frame an AnimatedTexture shows, as Godot reads the proxy's size at each batch", () => {
    const { players, player, gl: playerGl } = animatedSetup();
    const release = players.retain(player, { drawBase: false });
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setSource(player.proxy, [RECT_COMMAND]);
    const pixelSize = () =>
      (item.draw('quad').uniforms.get('params.color_texture_pixel_size') as { value: THREE.Vector2 }).value.x;
    players.draw(playerGl, 1, true);
    draw.writeRecords();
    const first = pixelSize();
    players.draw(playerGl, 0.3, true);
    draw.writeRecords();

    expect([first, pixelSize()]).toEqual([1, 1 / 2]);
    draw.dispose();
    release();
  });

  it.each([true, false])('changes texel size on an in-place resize with a source rebind %s', (rebind) => {
    const texture = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    try {
      draw.setSource(texture, [RECT_COMMAND]);
      const size = () =>
        (item.draw('quad').uniforms.get('params.color_texture_pixel_size') as { value: THREE.Vector2 }).value;
      expect(size().toArray()).toEqual([1 / 8, 1 / 4]);
      for (const [width, height] of [
        [16, 8],
        [16, 4],
        [8, 4],
      ] as const) {
        texture.image = { data: new Uint8Array(width * height * 4), width, height };
        texture.needsUpdate = true;
        if (rebind) draw.setSource(texture, [RECT_COMMAND]);
        draw.writeRecords();
        expect(size().toArray()).toEqual([1 / width, 1 / height]);
      }
    } finally {
      draw.dispose();
      texture.dispose();
    }
  });

  it('draws the rects setSource gives in the batches it already has', () => {
    const draw = drawOf();
    const [batch] = draw.object.children;
    const records = () =>
      Array.from(
        ((batch as THREE.Mesh).geometry.getAttribute('attrib_A') as THREE.InterleavedBufferAttribute).data
          .array as Float32Array
      );
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const before = records();

    draw.setSource(TEXTURE, [
      { ...RECT_COMMAND, region: { ...RECT_COMMAND.region, rect: { ...RECT, x: 3 } } },
    ]);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });

    expect([draw.object.children[0], records()]).not.toEqual([batch, before]);
    expect(draw.object.children[0]).toBe(batch);
  });

  it('matches fresh records and bounds when several runs change and then revert on one draw', () => {
    const mesh = meshCommand();
    const flipped: CanvasShaderCommand = {
      ...RECT_COMMAND,
      modulate: { r: 0.25, g: 1, b: 0.625, a: 0.5 },
      region: {
        rect: { x: -6, y: 2, w: -8, h: 5 },
        source: { x: 1, y: 3, w: 4, h: -1 },
        transpose: true,
        clipUv: true,
      },
    };
    const original = [RECT_COMMAND, RECT_COMMAND, mesh, RECT_COMMAND];
    const moved = [flipped, RECT_COMMAND, mesh, flipped];
    const colors = { finalModulate: { r: 0.5, g: 0.5, b: 1, a: 1 }, canvasModulate: WHITE };
    const held = drawOf(original);
    const owned = [...held.object.children];
    const read = (draw: typeof held) =>
      (draw.object.children as THREE.Mesh[]).map(({ geometry }, index) => {
        const bounds = [geometry.boundingBox!.clone(), geometry.boundingSphere!.clone()];
        if (index === 1) return bounds;
        const { floats, words } = batchRecordsOf(geometry);
        return [...bounds, ...floats.array, ...words.array];
      });
    held.setColors(colors);
    const initial = read(held);
    for (const commands of [moved, original]) {
      const fresh = drawOf(commands);
      fresh.setColors(colors);
      held.setCommands(commands);
      owned.forEach((batch, i) => expect(held.object.children[i]).toBe(batch));
      expect(read(held)).toEqual(read(fresh));
      if (commands === moved) expect(read(held)).not.toEqual(initial);
      fresh.dispose();
    }
    expect(read(held)).toEqual(initial);
    held.dispose();
  });

  it('bounds the selected slice of a MultiMesh again after in-place writes and replacement', () => {
    const rows = new Float32Array([1, 0, 0, 100, 0, 1, 0, 5, 1, 0, 0, -10, 0, 1, 0, 5]);
    const mesh = meshCommand();
    const placed = (offset: number): CanvasShaderCommand => ({
      ...mesh,
      kind: 'multimesh',
      instances: {
        count: 1,
        words: new Uint32Array(rows.buffer, offset * 4, 8),
        usesColors: false,
        usesCustomData: false,
      },
    });
    const initial = [RECT_COMMAND, placed(8), mesh];
    const draw = drawOf(initial);
    const box = (draw.object.children[1] as THREE.Mesh).geometry.boundingBox!;
    expect([box.min.x, box.max.x]).toEqual([-10, -2]);
    rows[11] = 3;
    draw.setCommands(initial);
    expect([box.min.x, box.max.x]).toEqual([3, 11]);
    draw.setCommands([RECT_COMMAND, placed(0), mesh]);
    expect([box.min.x, box.max.x]).toEqual([100, 108]);
    draw.dispose();
  });

  it('uploads the records when setColors writes them', () => {
    const draw = drawOf();
    const { data } = (draw.object.children[0] as THREE.Mesh).geometry.getAttribute(
      'attrib_A'
    ) as THREE.InterleavedBufferAttribute;
    const version = data.version;

    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });

    expect(data.version).toBeGreaterThan(version);
  });

  it("writes the item's position as the world of each rect when writeRecords runs", () => {
    const draw = drawOf([RECT_COMMAND, RECT_COMMAND]);
    draw.object.position.set(5, 7, 0);
    draw.object.updateMatrixWorld();

    draw.writeRecords();

    expect([0, 1].map((index) => rectWorldLanes(draw.object.children[0]!, index).slice(4))).toEqual([
      [5, -7],
      [5, -7],
    ]);
  });

  it('marks a whole run once per move, including a restore after a colour edit', () => {
    const draw = drawOf(Array.from({ length: 128 }, () => RECT_COMMAND));
    const batch = draw.object.children[0] as THREE.Mesh;
    const { data } = batch.geometry.getAttribute('attrib_A') as THREE.InterleavedBufferAttribute;
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const start = data.version;
    draw.object.position.set(5, 7, 0);
    draw.object.scale.x = -1;
    draw.writeRecords();
    draw.writeRecords();
    expect(data.version).toBe(start + 1);
    for (let i = 0; i < 128; i++) {
      expect(rectWorldLanes(batch, i)[0]).toBe(-1);
      expect(rectWorldLanes(batch, i).slice(4)).toEqual([5, -7]);
    }
    draw.setColors({ finalModulate: { ...WHITE, a: 0.5 }, canvasModulate: WHITE });
    const edited = data.version;
    draw.writeRecords();
    expect(data.version).toBe(edited);
    draw.object.position.set(0, 0, 0);
    draw.object.scale.x = 1;
    draw.writeRecords();
    expect(data.version).toBe(edited + 1);
    expect(rectWorldLanes(batch, 127)).toEqual(rectWorldLanes(batch, 0));
    expect(rectWorldLanes(batch, 127)[4]).toBe(0);
    draw.dispose();
  });

  it("writes the item's position as the world of a mesh when writeRecords runs", () => {
    const draw = drawOf([meshCommand()]);
    draw.object.position.set(5, 7, 0);
    draw.object.updateMatrixWorld();

    draw.writeRecords();

    const { world } = draw.object.children[0]!.userData.attributesConstants;
    expect([world.tx, world.ty]).toEqual([5, -7]);
  });

  it('keeps the current modulation separate across mesh draws', () => {
    const a = drawOf([meshCommand()]);
    const b = drawOf([meshCommand()]);
    const color = (draw: typeof a) => draw.object.children[0]!.userData.attributesConstants.modulation;
    const held = color(a);
    a.setColors({ finalModulate: { r: 0.125, g: 1, b: 2, a: 0.75 }, canvasModulate: WHITE });
    b.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    expect(color(a)).toBe(held);
    expect(color(a)).toEqual({ r: 0.125, g: 1, b: 2, a: 0.75 });
    expect(color(b)).toEqual(WHITE);
    a.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    expect(held).toEqual(WHITE);
    a.dispose();
    b.dispose();
  });

  it('draws a multimesh command as one batch of its instances', () => {
    const mesh = meshCommand();
    const instances = canvasInstances([
      { transform: new Float32Array([1, 0, 0, 0, 0, 1, 0, 0]), color: null, customData: null },
      { transform: new Float32Array([1, 0, 0, 9, 0, 1, 0, 0]), color: null, customData: null },
    ]);
    const { object } = drawOf([{ ...mesh, kind: 'multimesh', instances }]);
    const [batch] = object.children as THREE.Mesh[];

    expect([
      object.children.length,
      (batch!.geometry as THREE.InstancedBufferGeometry).instanceCount,
    ]).toEqual([1, 2]);
  });

  it("places a mesh by its command's transform inside the item", () => {
    const draw = drawOf([{ ...meshCommand(), transform: { a: 1, b: 0, c: 0, d: 1, tx: 3, ty: 4 } }]);
    draw.object.position.set(5, 7, 0);
    draw.object.updateMatrixWorld();

    draw.writeRecords();

    const { world } = draw.object.children[0]!.userData.attributesConstants;
    expect([world.tx, world.ty]).toEqual([8, -3]);
  });

  it("hands a mesh's object to the command's receiver, and takes it back", () => {
    const meshRef = vi.fn();
    const draw = drawOf([{ ...meshCommand(), meshRef }]);
    draw.handOver()();

    expect(meshRef.mock.calls).toEqual([[draw.object.children[0]], [null]]);
  });

  it("takes a mesh's object back through the cleanup its receiver returns, as a React ref does", () => {
    const release = vi.fn();
    const meshRef = vi.fn(() => release);
    const draw = drawOf([{ ...meshCommand(), meshRef }]);

    draw.handOver()();

    expect([meshRef.mock.calls.length, release.mock.calls.length]).toEqual([1, 1]);
  });

  it('hands nothing over before it is asked, as a render may build a draw it never commits', () => {
    const meshRef = vi.fn();
    drawOf([{ ...meshCommand(), meshRef }]);

    expect(meshRef).not.toHaveBeenCalled();
  });

  it('disposes the geometry of each batch', () => {
    const draw = drawOf([RECT_COMMAND, meshCommand()]);
    const disposed = vi.fn();
    for (const batch of draw.object.children)
      (batch as THREE.Mesh).geometry.addEventListener('dispose', disposed);

    draw.dispose();

    expect(disposed).toHaveBeenCalledTimes(2);
  });
});

describe('canvasShaderDraw textures', () => {
  const colorTexture = (draw: CanvasDraw) => draw.textures.get('color_texture')!.value as THREE.Texture;

  it('holds one upload hook across rebinds, variants and other draws using the same copy', () => {
    const source = new THREE.DataTexture(new Uint8Array(32), 4, 2);
    const layout = [RECT_COMMAND, meshCommand()];
    const first = itemOf();
    const second = itemOf();
    const a = drawOf(layout, first);
    const b = drawOf([RECT_COMMAND], second);
    a.setSource(source, layout);
    b.setSource(source, [RECT_COMMAND]);
    const shared = colorTexture(first.draw('quad'));
    const upload = shared.onUpdate;
    expect(upload).toBeTypeOf('function');
    expect(shared).toBe(colorTexture(first.draw('attributes')));
    expect(shared).toBe(colorTexture(second.draw('quad')));
    a.setSource(source, layout);
    b.setSource(null, [RECT_COMMAND]);
    expect(shared.onUpdate).toBe(upload);
    b.dispose();
    b.dispose();
    expect(shared.onUpdate).toBe(upload);
    a.setSource(null, layout);
    expect(shared.onUpdate).toBeNull();
    a.dispose();
    a.setSource(source, layout);
    expect(colorTexture(first.draw('quad')).onUpdate).toBeTypeOf('function');
    a.dispose();
    source.dispose();
  });

  it("binds the item's texture for its commands", () => {
    const item = itemOf();
    drawOf([meshCommand()], item);

    expect(colorTexture(item.draw('attributes')).image).toBe(TEXTURE.image);
  });

  it("draws an untextured mesh through a second material that binds Godot's white texture", () => {
    const item = itemOf();
    const { object } = drawOf([meshCommand(), { ...meshCommand(), isUntextured: true }], item);
    const untextured = item.untexturedDraw('attributes');

    expect((object.children[1] as THREE.Mesh).material).toBe(untextured.material);
    expect(colorTexture(untextured).image).not.toBe(TEXTURE.image);
  });
});

describe('disposeCanvasShader', () => {
  it('disposes the material of each variant its draws use', () => {
    const item = itemOf();
    drawOf([RECT_COMMAND, meshCommand()], item);
    const disposed = vi.fn();
    item.draw('quad').material.addEventListener('dispose', disposed);
    item.draw('attributes').material.addEventListener('dispose', disposed);

    disposeCanvasShader(item);

    expect(disposed).toHaveBeenCalledTimes(2);
  });

  it('disposes the material that draws an untextured mesh', () => {
    const item = itemOf();
    drawOf([{ ...meshCommand(), isUntextured: true }], item);
    const disposed = vi.fn();
    item.untexturedDraw('attributes').material.addEventListener('dispose', disposed);

    disposeCanvasShader(item);

    expect(disposed).toHaveBeenCalledOnce();
  });

  it("adds no draw hook when a relayout builds the item's draw again", () => {
    const item = itemOf();
    drawOf([RECT_COMMAND], item).dispose();
    const added = vi.spyOn(DrawHooks.prototype, 'add');

    drawOf([RECT_COMMAND], item);

    expect(added).not.toHaveBeenCalled();
    added.mockRestore();
  });

  it('keeps every variant listed for a second explicit disposal', () => {
    const item = itemOf();
    drawOf([RECT_COMMAND], item);
    const disposed = vi.fn();
    item.draw('quad').material.addEventListener('dispose', disposed);

    disposeCanvasShader(item);
    disposeCanvasShader(item);

    expect(disposed).toHaveBeenCalledTimes(2);
  });
});

describe('warnOnTranslatorFault', () => {
  it('warns for a variant the item draws after the warning is set', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const item = itemOf();
    warnOnTranslatorFault(shaderOf(VALID), item);

    drawOf([meshCommand()], item);
    item.draw('attributes').material.onTranslatorFault!({ message: 'y' } as never);

    expect(warn).toHaveBeenCalledOnce();
  });

  it('warns once for a shader whose program the GPU refuses twice', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    const shader = shaderOf(VALID);
    const item = itemOf();

    drawOf([RECT_COMMAND], item);
    warnOnTranslatorFault(shader, item);
    const { onTranslatorFault } = item.draw('quad').material;
    onTranslatorFault!({ message: 'x' } as never);
    onTranslatorFault!({ message: 'x' } as never);

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      '[material] The previewer failed to draw this canvas_item shader: x'
    );
  });
});

describe('canvasShaderDraw anisotropy', () => {
  /** A texture with a mipmap chain, which the anisotropic filters sample. */
  const mipmapped = () => {
    const texture = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
    texture.mipmaps = [
      { data: new Uint8Array(8 * 4 * 4), width: 8, height: 4 },
      { data: new Uint8Array(4 * 2 * 4), width: 4, height: 2 },
    ];
    return texture;
  };

  /** The taps the draw writes for its bound texture, with `filter` on a renderer that has stored it. */
  function tapsWritten(filter: 'nearest_mipmap_anisotropic' | 'nearest_mipmap') {
    const { gl: context, renderer } = fakeCanvasRenderer({ isAllocated: true });
    const sampling = {
      maps: DEFAULT_CANVAS_MAPS,
      textureState: { ...GODOT_CANVAS_TEXTURE_STATE, filter },
      sampling: GODOT_SAMPLING,
      sdf: NO_SDF,
      snapsVerticesToPixel: false,
    };
    const draw = canvasShaderDraw(
      { ...gl, ...renderer } as unknown as THREE.WebGLRenderer,
      itemOf(),
      sampling,
      [RECT_COMMAND]
    );
    draw.setSource(mipmapped(), [RECT_COMMAND]);
    return context.texParameterf.mock.calls
      .filter(([, parameter]) => parameter === MAX_ANISOTROPY_PARAMETER)
      .map(([, , taps]) => taps);
  }

  it("writes the 4 taps three skips for a nearest magnification, as the canvas's default sampler reads", () => {
    expect(tapsWritten('nearest_mipmap_anisotropic')).toEqual([4]);
  });

  it('writes no taps for a filter that is not anisotropic', () => {
    expect(tapsWritten('nearest_mipmap')).toEqual([]);
  });

  it('refreshes taps on the same texture after a filter change or an upload', () => {
    const { gl: context, renderer } = fakeCanvasRenderer({ isAllocated: true });
    const source = mipmapped();
    const item = itemOf();
    const draw = canvasShaderDraw(
      { ...gl, ...renderer } as unknown as THREE.WebGLRenderer,
      item,
      {
        maps: DEFAULT_CANVAS_MAPS,
        textureState: { ...GODOT_CANVAS_TEXTURE_STATE, filter: 'nearest_mipmap_anisotropic' },
        sampling: GODOT_SAMPLING,
        sdf: NO_SDF,
        snapsVerticesToPixel: false,
      },
      [RECT_COMMAND]
    );
    draw.setSource(source, [RECT_COMMAND]);
    const copy = item.draw('quad').textures.get('color_texture')!.value as THREE.Texture;
    copy.anisotropy = 2;
    draw.setSource(source, [RECT_COMMAND]);
    draw.setSource(source, [RECT_COMMAND]);
    copy.onUpdate?.(copy);
    expect(context.texParameterf.mock.calls.map(([, , taps]) => taps)).toEqual([4, 2, 2]);
    draw.dispose();
    source.dispose();
  });
});

describe('canvasShaderDraw lighting', () => {
  const rowOf = (r: number): CanvasLightRow => ({
    textureMatrix: { a: 0, b: 0, c: 0, d: 0, tx: 0, ty: 0 },
    color: { r, g: 0.25, b: 1, a: 2 },
    flags: 0,
    height: 0,
    position: { x: 0, y: -1 },
    atlasRect: { x: 0, y: 0, w: 0, h: 0 },
    shadow: null,
  });

  const lightOf = (
    sequence: number | null,
    row: CanvasLightRow | null,
    cookie?: THREE.Texture
  ): CanvasLightDeclaration => ({
    reach:
      sequence === null
        ? directionalLightCullKey(0, 0)
        : { ...DEFAULT_LIGHT_CULL_KEY, layerMin: 0, layerMax: 0 },
    sequence,
    slot: sequence === null ? 0 : undefined,
    shadowItemCullMask: null,
    tintsShadow: false,
    mixes: false,
    rowSource: { cookie, listedRow: () => row, shadowedLight: () => null },
  });

  /** A sun at index 0 of `light_array`, then the positional ordinals 1 and 2 at indices 1 and 2. */
  const rows = (): CanvasLightRows => ({
    lights: new Map([
      [0, lightOf(null, rowOf(0.5))],
      [1, lightOf(0, rowOf(0.75))],
      [2, lightOf(1, rowOf(1))],
    ]),
    shadows: new TemplateShadows(),
  });

  const lightingOf = (lights: readonly number[] = [2, 1]) => ({
    rows: rows(),
    layer: 0,
    lights,
    shadowMasked: new Set<number>(),
  });

  // The node handler counts one render for each draw, so each draw here takes the next.
  let renderId = 0;

  /** Runs `variant`'s hooks as a render draws `object`, and answers the light words it binds. */
  function render(
    item: ReturnType<typeof itemOf>,
    draw: ReturnType<typeof drawOf>,
    variant: CanvasVariant = 'quad',
    object: THREE.Object3D = draw.object
  ) {
    const canvasDraw = item.draw(variant);
    const frame = nodeFrameOf(object);
    canvasDraw.drawHooks.run(frame);
    return canvasDraw.uniformBlocks.get('light_array')!.node.wordsOf(frame);
  }

  const nodeFrameOf = (object: THREE.Object3D, camera: THREE.Camera = new THREE.OrthographicCamera()) =>
    ({ renderer: {}, renderId: ++renderId, frameId: 1, object, camera }) as never;

  /** `directional_light_count` of std140 `CanvasData` (canvas_uniforms_inc.glsl:131), in words. */
  const DIRECTIONAL_LIGHT_COUNT_WORD = 64;
  /** `sdf_to_tex` of std140 `CanvasData` (canvas_uniforms_inc.glsl:127), in words. */
  const SDF_TO_TEX_WORD = 56;

  /** Runs the quad's hooks as a render draws `draw` with `camera`, and answers the canvas words it binds. */
  function canvasDataWords(
    item: ReturnType<typeof itemOf>,
    draw: ReturnType<typeof drawOf>,
    camera?: THREE.Camera
  ) {
    const frame = nodeFrameOf(draw.object, camera);
    item.draw('quad').drawHooks.run(frame);
    return item.draw('quad').blocks.get('canvas_data')!.node.wordsOf(frame)!;
  }

  it("binds one canvas data block for the items of a canvas in a render, as Godot's one state buffer", () => {
    const camera = new THREE.OrthographicCamera();
    const [first, second] = [itemOf(), itemOf()];
    const draws = [drawOf([RECT_COMMAND], first), drawOf([RECT_COMMAND], second)];
    for (const draw of draws) draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });

    const words = [canvasDataWords(first, draws[0]!, camera), canvasDataWords(second, draws[1]!, camera)];

    expect(words[1]).toBe(words[0]);
  });

  it('binds a canvas data block of its own for an item in another canvas, as Godot does for each layer', () => {
    const camera = new THREE.OrthographicCamera();
    const [root, layered] = [itemOf(), itemOf()];
    const draws = [drawOf([RECT_COMMAND], root), drawOf([RECT_COMMAND], layered)];
    for (const draw of draws) draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const layer = new THREE.Object3D();
    markCanvasFrame(layer);
    layer.add(draws[1]!.object);

    const words = [canvasDataWords(root, draws[0]!, camera), canvasDataWords(layered, draws[1]!, camera)];

    expect(words[1]).not.toBe(words[0]);
  });

  it('looks the canvas up once a draw, which every hook of the draw shares', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());
    vi.mocked(canvasFrameOf).mockClear();

    item.draw('quad').drawHooks.run(nodeFrameOf(draw.object));

    expect(canvasFrameOf).toHaveBeenCalledTimes(1);
  });

  it('looks the canvas up again at the next draw, so a moved item binds the block of its new canvas', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const quad = item.draw('quad');
    const frame = nodeFrameOf(draw.object) as { renderId: number };
    quad.drawHooks.run(frame as never);
    const before = quad.blocks.get('canvas_data')!.node.wordsOf(frame as never);
    const layer = new THREE.Object3D();
    markCanvasFrame(layer);
    layer.add(draw.object);

    frame.renderId += 1;
    quad.drawHooks.run(frame as never);

    expect(quad.blocks.get('canvas_data')!.node.wordsOf(frame as never)).not.toBe(before);
  });

  it("binds its canvas's SDF as the canvas data binds, and Godot's zero texture while none is drawn", () => {
    const sdf: { texture: THREE.Texture | null; oversize: number } = { texture: null, oversize: 1 };
    const item = itemOf('shader_type canvas_item;\nvoid fragment() { COLOR = vec4(texture_sdf(UV)); }\n');
    const draw = drawOf([RECT_COMMAND], item, 0, sdf);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const bound = () => {
      canvasDataWords(item, draw);
      return item.draw('quad').textures.get('sdf_texture')!.value;
    };
    const unDrawn = bound();
    sdf.texture = TEXTURE;

    expect([unDrawn, bound()]).toEqual([placeholderOf('texture2D'), TEXTURE]);
  });

  it("writes its canvas's SDF oversize into the canvas data, as the SDF rect grows by it", () => {
    const item = itemOf();
    const sdfToTex = (oversize: number) => {
      const draw = drawOf([RECT_COMMAND], item, 0, { texture: null, oversize });
      draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
      return Array.from(canvasDataWords(item, draw).words.slice(SDF_TO_TEX_WORD, SDF_TO_TEX_WORD + 4));
    };

    expect(sdfToTex(3)).not.toEqual(sdfToTex(0));
  });

  it("writes the light frame's directional count into the canvas data the draw binds", () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());

    expect(canvasDataWords(item, draw).words[DIRECTIONAL_LIGHT_COUNT_WORD]).toBe(1);
  });

  const lightingBit = (item: ReturnType<typeof itemOf>) =>
    (item.draw('quad').specialisations.get('pso_sc_packed_0')!.value as number) & 1;

  /** The light flags and list that `variant`'s next draws read from Params. */
  function paramsLights(item: ReturnType<typeof itemOf>, variant: CanvasVariant = 'quad') {
    const { uniforms } = item.draw(variant);
    const valueOf = (name: string) => (uniforms.get(name) as { value: unknown }).value;
    return { flags: valueOf('params.flags'), lights: [...(valueOf('params.lights') as number[])] };
  }

  it('draws the lit variant while lights reach the item, and the unlit one again without', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);

    draw.setLighting(lightingOf());
    const lit = lightingBit(item);
    draw.setLighting(null);

    expect([lit, lightingBit(item)]).toEqual([1, 0]);
  });

  /** The bits of the lights [2, 1] at their indices 2 and 1 of `light_array`. */
  const BITS = { flags: 2, lights: [2 | (1 << 8), 0, 0, 0] };

  it("writes the item's light count and indices into its rect draw's Params before the render", () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());
    render(item, draw);

    draw.writeRecords();

    expect(paramsLights(item)).toEqual(BITS);
  });

  it('writes the shadow-masked bit when only the shadowed lights change', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const lighting = lightingOf();
    draw.setLighting(lighting);
    render(item, draw);
    draw.writeRecords();

    draw.setLighting({ ...lighting, shadowMasked: new Set([2]) });
    draw.writeRecords();

    expect(((paramsLights(item).flags as number) >> 13) & 1).toBe(1);
  });

  it("keeps a lit build's light list while a new build of the item is made beside it", () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());
    render(item, draw);
    draw.writeRecords();

    drawOf([RECT_COMMAND], item);

    expect(paramsLights(item)).toEqual(BITS);
  });

  it('keeps the written light list while a new lighting of the same lights comes each frame', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    const lightsNode = item.draw('quad').uniforms.get('params.lights') as { value: unknown };
    draw.setLighting(lightingOf());
    render(item, draw);
    draw.writeRecords();
    const written = lightsNode.value;

    draw.setLighting(lightingOf());
    render(item, draw);
    draw.writeRecords();

    expect(lightsNode.value).toBe(written);
  });

  it('writes no light into Params before the first render lists the lights', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());

    draw.writeRecords();

    expect(paramsLights(item).flags).toBe(0);
  });

  it('writes the light list out of Params once the item draws unlit', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());
    render(item, draw);
    draw.writeRecords();

    draw.setLighting(null);
    draw.writeRecords();

    expect(paramsLights(item).flags).toBe(0);
  });

  it("writes the item's light list into its mesh draw's Params", () => {
    const item = itemOf();
    const draw = drawOf([meshCommand()], item);
    draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
    draw.setLighting(lightingOf());
    draw.writeRecords();
    render(item, draw, 'attributes', draw.object.children[0]);

    draw.writeRecords();

    expect(paramsLights(item, 'attributes')).toEqual(BITS);
  });

  it.each(['cached', 'compiling', 'unshaded'])(
    'credits only the selected rows of a submitted %s atlas draw',
    async (program) => {
      let revision = 1;
      const recorder = new JobRecorder(() => revision);
      const view = recorder.view();
      const field = () => {
        const data = new Uint8Array(4);
        const cookie = new THREE.DataTexture(data, 1, 1);
        const job = view.create('noise-texture-2d', {})!;
        job.start('sync', 0);
        job.execute();
        job.finish('success', { levels: [{ data }] });
        job.apply(() => cookie);
        view.delivered(cookie, job);
        return { cookie, release: view.hold(cookie)! };
      };
      const large = field();
      const small = field();
      const hidden = field();
      const masked = field();
      const unpacked = field();
      const extra = Array.from({ length: 16 }, field);
      const held = [small, large, masked, hidden, ...extra];
      for (const { cookie } of held) holdDecalTexture(cookie);
      updateDecalAtlas(4096);
      // A changed source without a repack must still identify the first copy.
      small.cookie.image = hidden.cookie.image;
      const now = performance.now();
      view.upload(large.cookie.image.data!.buffer, 4, now, now);
      large.release();
      await Promise.resolve();
      revision++;
      const release = view.hold(large.cookie)!;
      const placed = { ...rowOf(1), atlasRect: { x: 0, y: 0, w: 0.25, h: 0.25 } };
      const lighting = lightingOf([20, 35, 12, 51, ...extra.map((_, i) => 100 + i)]);
      lighting.shadowMasked.add(35);
      lighting.rows.lights = new Map([
        [1, lightOf(null, rowOf(1))],
        [12, lightOf(0, null, hidden.cookie)],
        [18, lightOf(1, placed, masked.cookie)],
        [20, lightOf(2, placed, small.cookie)],
        [35, lightOf(3, placed, large.cookie)],
        [51, lightOf(4, rowOf(1), unpacked.cookie)],
        ...extra.map(({ cookie }, i) => [100 + i, lightOf(5 + i, placed, cookie)] as const),
      ]);
      const unshaded = program === 'unshaded';
      const item = itemOf(
        unshaded ? VALID.replace('void fragment', 'render_mode unshaded;\nvoid fragment') : VALID
      );
      const layout = [meshCommand()];
      const renderer = cpuOnlyRenderer();
      Object.assign(renderer.getContext(), context, FAKE_GL);
      const storage = {} as WebGLTexture;
      const unrelated = {} as WebGLTexture;
      const properties = { __webglTexture: program === 'compiling' ? undefined : storage };
      let submitted = false;
      Object.assign(renderer, {
        state: { bindTexture: vi.fn() },
        properties: {
          get: (texture: THREE.Texture) =>
            texture === item.draw('attributes').textures.get('atlas_texture')?.value ? properties : {},
        },
        getRenderTarget: gl.getRenderTarget,
        getDrawingBufferSize: gl.getDrawingBufferSize,
        renderBufferDirect: () => {
          if (program === 'compiling') render(item, draw, 'attributes', draw.object.children[0]);
          if (submitted) properties.__webglTexture = storage;
          renderer.state.bindTexture(FAKE_GL.TEXTURE_2D, unshaded ? unrelated : storage, FAKE_GL.TEXTURE0);
          if (submitted) renderer.info.render.calls++;
        },
      });
      const bound = {
        maps: DEFAULT_CANVAS_MAPS,
        textureState: GODOT_CANVAS_TEXTURE_STATE,
        sampling: GODOT_SAMPLING,
        sdf: NO_SDF,
        snapsVerticesToPixel: false,
      };
      const draw = canvasShaderDraw(renderer, item, bound, layout);
      draw.setSource(null, layout);
      draw.setColors({ finalModulate: WHITE, canvasModulate: WHITE });
      draw.setLighting(lighting);
      const profile = startFrameCount(renderer, () => {}, undefined, undefined, view);
      const frame = (index: number, other?: THREE.Mesh) => {
        const mesh = draw.object.children[0] as THREE.Mesh;
        profile.beginFrame(index);
        draw.writeRecords();
        if (program !== 'compiling') item.draw('attributes').drawHooks.run(nodeFrameOf(mesh));
        renderer.renderBufferDirect(
          new THREE.Camera(),
          new THREE.Scene(),
          mesh.geometry,
          (other ?? mesh).material as THREE.Material,
          other ?? mesh,
          { start: 0, count: Infinity }
        );
        const report = view.frameSnapshot(true);
        profile.endFrame();
        view.drawn(revision);
        return report;
      };
      try {
        frame(1);
        frame(2);
        submitted = true;
        frame(3, new THREE.Mesh());
        expect(recorder.snapshot().jobs.every((job) => job.deliveries.at(-1)!.firstFrame === null)).toBe(
          true
        );
        if (program === 'compiling') properties.__webglTexture = undefined;
        const report = frame(4);
        await Promise.resolve();
        expect(report.jobs).toEqual(recorder.snapshot().jobs);
        expect(report.summary).toMatchObject({ uploads: 1, uploadBytes: 4, discarded: 0, stale: 1 });
        if (unshaded) {
          expect(report.jobs.every((job) => job.deliveries.at(-1)!.firstFrame === null)).toBe(true);
          return;
        }
        expect(report.jobs.map((job) => job.deliveries.at(-1))).toMatchObject([
          { firstFrame: 4, frameSource: 'light-atlas', uploadDelivery: 0, uploads: 0 },
          { firstFrame: 4, frameSource: 'light-atlas', uploads: 0 },
          { firstFrame: null },
          { firstFrame: null },
          { firstFrame: null },
          ...extra.map((_, i) => ({ firstFrame: i < 12 ? 4 : null })),
        ]);
      } finally {
        profile.stop();
        release();
        for (const { cookie } of held) releaseDecalTexture(cookie);
        for (const source of [small, hidden, masked, unpacked, ...extra]) source.release();
        draw.dispose();
        disposeCanvasShader(item);
      }
    }
  );

  it("binds the light atlas to a lit draw's atlas texture", () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    const placeholder = item.draw('quad').textures.get('atlas_texture')?.value;

    draw.setLighting(lightingOf());

    expect(item.draw('quad').textures.get('atlas_texture')!.value).not.toBe(placeholder);
  });

  it('binds the shadow atlas as the light block binds, once every texture node of the draw has updated', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    const shadowAtlas = item.draw('quad').textures.get('shadow_atlas_texture')!;
    const placeholder = shadowAtlas.value;
    const lighting = lightingOf();
    const texture = new THREE.Texture();
    vi.spyOn(lighting.rows.shadows, 'atlasRead', 'get').mockImplementation(() => ({ texture, size: 2048 }));
    draw.setLighting(lighting);
    const frame = nodeFrameOf(draw.object);

    item.draw('quad').drawHooks.run(frame);
    const inHooks = shadowAtlas.value;
    item.draw('quad').uniformBlocks.get('light_array')!.node.wordsOf(frame);

    expect([inHooks, shadowAtlas.value]).toEqual([placeholder, texture]);
  });

  it('binds no shadow atlas once no light casts, as the last one may be disposed', () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    const shadowAtlas = item.draw('quad').textures.get('shadow_atlas_texture')!;
    const placeholder = shadowAtlas.value;
    const lighting = lightingOf();
    const atlasRead: { texture: THREE.Texture | null; size: number } = {
      texture: new THREE.Texture(),
      size: 2048,
    };
    vi.spyOn(lighting.rows.shadows, 'atlasRead', 'get').mockImplementation(() => atlasRead);
    draw.setLighting(lighting);
    render(item, draw);

    atlasRead.texture = null;
    render(item, draw);

    expect(shadowAtlas.value).toBe(placeholder);
  });

  it("points a lit draw at its canvas layer's light rows", () => {
    const item = itemOf();
    const draw = drawOf([RECT_COMMAND], item);
    draw.setLighting(lightingOf());

    const words = render(item, draw)!;

    expect(Array.from(words.floats.slice(16, 20))).toEqual([0.5, 0.25, 1, 2]);
  });
});
