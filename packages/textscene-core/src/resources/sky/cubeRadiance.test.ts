import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testRenderer } from '../../testing/recordingWebGL';
import { installNodesHandler } from '../../shaders/nodesHandler';
import { parsedShader } from '../../shaders/language/parseShader';
import { transpileCubemapSky } from '../../shaders/sky/cubemapSky';
import { cubemapFilterSamples } from '../../godot/rendering/environment/cubemapFilter';
import { ENVIRONMENT_DEFAULT_TONE_MAPPING } from '../../godot/rendering/environment/toneMapping';
import { handleOf } from '../../r3f/sharedTexture';
import { CubeRadiance } from './cubeRadiance';

const SIZE = 32;
/** `radianceCubeMipmaps(32)`. */
const MIPMAPS = 4;

const ORIGIN = { x: 0, y: 0, z: 0 };

interface DrawnFace {
  readonly target: Parameters<THREE.WebGLRenderer['setRenderTarget']>[0];
  readonly face: number;
  readonly mip: number;
  /** The width of the viewport the draw covers. */
  readonly width: number;
}

async function recordedRadiance() {
  const { renderer } = await testRenderer();
  installNodesHandler(renderer, 'linear');
  const sky = transpileCubemapSky(parsedShader('shader_type sky;\nvoid sky() { COLOR = EYEDIR; }', {}), '');
  const context = renderer.getContext() as WebGL2RenderingContext;
  const blit = vi.spyOn(context, 'blitFramebuffer');
  const framebuffers = vi.spyOn(context, 'createFramebuffer');
  const parameters = vi.spyOn(context, 'texParameteri');
  const generate = vi.spyOn(context, 'generateMipmap');
  const radiance = new CubeRadiance(renderer, sky, SIZE, ENVIRONMENT_DEFAULT_TONE_MAPPING, [], 1);
  const drawn: DrawnFace[] = [];
  const setTarget = renderer.setRenderTarget.bind(renderer);
  vi.spyOn(renderer, 'setRenderTarget').mockImplementation((target, face = 0, mip = 0) => {
    drawn.push({ target, face, mip, width: target?.viewport.z ?? 0 });
    setTarget(target, face, mip);
  });
  return { radiance, drawn, renderer, context, framebuffers, parameters, generate, blit };
}

/** The faces drawn into the radiance cube, as `face@mip`. */
const filtered = (radiance: CubeRadiance, drawn: readonly DrawnFace[]) =>
  drawn.filter(({ target }) => target?.texture === radiance.cube).map(({ face, mip }) => `${face}@${mip}`);

const facesAt = (mip: number) => [0, 1, 2, 3, 4, 5].map((face) => `${face}@${mip}`);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('CubeRadiance', () => {
  it('holds a cube of the mips Godot allocates, as rasterizer_scene_gles3.cpp:622 counts them', async () => {
    const { radiance } = await recordedRadiance();
    expect(radiance.cube.mipmaps).toHaveLength(MIPMAPS);
    radiance.dispose();
  });

  it('reuses six raw framebuffers across all mip levels and bakes', async () => {
    const { radiance, context, framebuffers, parameters, generate, blit } = await recordedRadiance();
    radiance.bakeAgain(ORIGIN, 1);
    expect(framebuffers).toHaveBeenCalledTimes(6 + 6 * MIPMAPS);
    expect(generate).not.toHaveBeenCalled();
    expect(framebuffers.mock.invocationCallOrder.at(-1)).toBeLessThan(blit.mock.invocationCallOrder[0]!);
    expect(
      parameters.mock.calls
        .filter(([target, key]) => target === context.TEXTURE_CUBE_MAP && key === context.TEXTURE_MAX_LEVEL)
        .map(([, , value]) => value)
    ).toEqual([MIPMAPS - 1, MIPMAPS - 1]);
    radiance.dispose();
  });

  it('linearly halves all six faces down to the capped mip, including a first-layer rebake', async () => {
    const { radiance, context, blit, renderer, drawn } = await recordedRadiance();
    const chain = [16, 8, 4].flatMap((size) =>
      Array.from({ length: 6 }, () => [
        0,
        0,
        size * 2,
        size * 2,
        0,
        0,
        size,
        size,
        context.COLOR_BUFFER_BIT,
        context.LINEAR,
      ])
    );
    expect(blit.mock.calls).toEqual(chain);
    blit.mockClear();
    const attach = vi.spyOn(context, 'framebufferTexture2D').mockClear();
    radiance.bakeFirstLayerAgain(ORIGIN, 1);
    radiance.filterLayer(2);
    expect(blit.mock.calls).toEqual(chain);
    const copies = attach.mock.calls.filter(([target]) => target !== context.FRAMEBUFFER);
    const raw = drawn[0]!.target;
    if (!(raw instanceof THREE.WebGLCubeRenderTarget)) throw new Error('Expected a raw cube target');
    const texture = handleOf(renderer, raw.texture).__webglTexture;
    expect(texture).toBeTruthy();
    for (const copy of copies) expect(copy[3]).toBe(texture);
    expect(copies).toEqual(
      [1, 2, 3].flatMap((level) =>
        [0, 1, 2, 3, 4, 5].flatMap((face) => {
          const side = context.TEXTURE_CUBE_MAP_POSITIVE_X + face;
          return [
            [context.READ_FRAMEBUFFER, context.COLOR_ATTACHMENT0, side, texture, level - 1],
            [context.DRAW_FRAMEBUFFER, context.COLOR_ATTACHMENT0, side, texture, level],
          ];
        })
      )
    );
    radiance.dispose();
  });

  it('allocates the partial chain once per raw texture, including a replacement after context loss', async () => {
    const { radiance, context, drawn } = await recordedRadiance();
    radiance.bakeFirstLayerAgain(ORIGIN, 1);
    const raw = drawn[0]!.target!;
    raw.dispose();
    const allocate = vi.spyOn(context, 'texImage2D').mockClear();
    radiance.bakeFirstLayerAgain(ORIGIN, 1);
    radiance.bakeAgain(ORIGIN, 1);
    expect(allocate.mock.calls.filter(([, level]) => level > 0)).toEqual(
      [16, 8, 4].flatMap((size, index) =>
        Array.from({ length: 6 }, (_, face) => [
          context.TEXTURE_CUBE_MAP_POSITIVE_X + face,
          index + 1,
          context.RGBA16F,
          size,
          size,
          0,
          context.RGBA,
          context.HALF_FLOAT,
          null,
        ])
      )
    );
    radiance.dispose();
  });

  it('restores the active target and bindings when a blit throws', async () => {
    const { renderer, radiance, context, blit } = await recordedRadiance();
    const target = new THREE.WebGLCubeRenderTarget(SIZE);
    renderer.setRenderTarget(target, 3);
    const bind = vi.spyOn(context, 'bindFramebuffer');
    blit.mockImplementationOnce(() => {
      throw new Error('context lost');
    });
    expect(() => radiance.bakeFirstLayerAgain(ORIGIN, 1)).toThrow('context lost');
    expect(bind.mock.calls.at(-2)?.[0]).toBe(context.FRAMEBUFFER);
    expect(bind.mock.invocationCallOrder.at(-2)).toBeGreaterThan(blit.mock.invocationCallOrder.at(-1)!);
    expect(renderer.getRenderTarget()).toBe(target);
    expect(renderer.getActiveCubeFace()).toBe(3);
    renderer.setRenderTarget(null);
    target.dispose();
    radiance.dispose();
  });

  it('filters every mip of the six faces in a full bake (rasterizer_scene_gles3.cpp:1016-1019)', async () => {
    const { radiance, drawn } = await recordedRadiance();
    radiance.bakeAgain(ORIGIN, 1);
    expect(filtered(radiance, drawn)).toEqual([0, 1, 2, 3].flatMap(facesAt));
    radiance.dispose();
  });

  it('covers each mip with a viewport of its size (cubemap_filter.cpp:142-143)', async () => {
    const { radiance, drawn } = await recordedRadiance();
    radiance.bakeAgain(ORIGIN, 1);
    const widths = drawn
      .filter(({ target }) => target?.texture === radiance.cube)
      .map(({ mip, width }) => [mip, width]);
    expect(new Set(widths.map((pair) => pair.join('@')))).toEqual(new Set(['0@32', '1@16', '2@8', '3@4']));
    radiance.dispose();
  });

  it('copies only the first mip in a bake of the first layer (rasterizer_scene_gles3.cpp:1021)', async () => {
    const { radiance, drawn } = await recordedRadiance();
    radiance.bakeFirstLayerAgain(ORIGIN, 1);
    expect(filtered(radiance, drawn)).toEqual(facesAt(0));
    radiance.dispose();
  });

  it('draws six faces of the sky before it filters (rasterizer_scene_gles3.cpp:1010-1014)', async () => {
    const { radiance, drawn } = await recordedRadiance();
    radiance.bakeFirstLayerAgain(ORIGIN, 1);
    const skyFaces = drawn.filter(
      ({ target }) => target && target.texture !== radiance.cube && target.isRenderTarget
    );
    expect(skyFaces.map(({ face, mip }) => `${face}@${mip}`)).toEqual(facesAt(0));
    radiance.dispose();
  });

  it('filters a layer from its GGX samples (cubemap_filter.cpp:151-195)', async () => {
    const { radiance, renderer } = await recordedRadiance();
    const read: unknown[] = [];
    const render = renderer.render.bind(renderer);
    vi.spyOn(renderer, 'render').mockImplementation((object, camera) => {
      const { uniforms } = (object as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>).material;
      read.push({ count: uniforms.sample_count!.value, weight: uniforms.weight!.value });
      render(object, camera);
    });
    radiance.filterLayer(2);
    const { count, weight } = cubemapFilterSamples(2, MIPMAPS, SIZE);
    expect(read).toEqual(Array.from({ length: 6 }, () => ({ count, weight })));
    radiance.dispose();
  });

  it('covers the whole face with the filter, on the screen quad of Godot (copy_effects.cpp:81-94)', async () => {
    const { radiance, renderer } = await recordedRadiance();
    const corners: THREE.Box3[] = [];
    const render = renderer.render.bind(renderer);
    vi.spyOn(renderer, 'render').mockImplementation((object, camera) => {
      const { geometry } = object as THREE.Mesh;
      geometry.computeBoundingBox();
      corners.push(geometry.boundingBox!.clone());
      render(object, camera);
    });
    radiance.filterLayer(1);
    const face = new THREE.Box3(new THREE.Vector3(-1, -1, 0), new THREE.Vector3(1, 1, 0));
    expect(corners.map((box) => box.equals(face))).toEqual(Array.from({ length: 6 }, () => true));
    radiance.dispose();
  });

  it('frees the sky and its cubes when its first bake fails (error case)', async () => {
    const { renderer } = await testRenderer();
    installNodesHandler(renderer, 'linear');
    const sky = transpileCubemapSky(parsedShader('shader_type sky;\nvoid sky() { COLOR = EYEDIR; }', {}), '');
    const freed: string[] = [];
    sky.mesh.material.addEventListener('dispose', () => freed.push('sky'));
    vi.spyOn(THREE.WebGLCubeRenderTarget.prototype, 'dispose').mockImplementation(
      () => void freed.push('cube')
    );
    vi.spyOn(renderer, 'render').mockImplementation(() => {
      throw new Error('context lost');
    });

    expect(() => new CubeRadiance(renderer, sky, SIZE, ENVIRONMENT_DEFAULT_TONE_MAPPING, [], 1)).toThrow(
      'context lost'
    );
    expect(freed).toEqual(['sky', 'cube', 'cube']);
  });

  it('draws nothing for a layer past its last mip, which Godot never filters (edge case)', async () => {
    const { radiance, drawn } = await recordedRadiance();
    radiance.filterLayer(MIPMAPS);
    expect(filtered(radiance, drawn)).toEqual([]);
    radiance.dispose();
  });
});
