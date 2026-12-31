/**
 * `useTexture2D`: the texture a Texture2D slot holds. A PointLight2D cookie is a `GradientTexture2D`
 * sub-resource, which a path resolver finds nothing for.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useTexture2D, useTexture2DRid } from './useTexture2D';
import { referenceIn } from './reading/scopedReference.testkit';
import type { TscnExternalResource, TscnInternalResource } from '../parser/types';
import { parseTresFile, type ParsedResource } from '../parser/parsedResource';
import { TscnParser } from '../parser/TscnParser';
import { NodeDispatcher } from '../r3f/NodeDispatcher';
import { HierarchyProvider } from '../r3f/contexts/HierarchyContext';
import { JobRecorder } from '../r3f/frameProfile/jobRecorder';
import { ResourceLoaderProvider } from './ResourceLoaderContext';
import { createFakeResourceLoader, withJobRunner } from './testing/createFakeResourceLoader';
import { fakeJobRunner } from '../workers/fakeJobRunner.testkit';
import { loadWorkerJobs } from '../workers/loadWorkerJobs';
import { resetProceduralTextures, type JobRunner } from './textures/proceduralBuilds';
import { imageSize } from './formats/image/imagePixels';
import { texture2DPlaceholder } from './textures/texture2DPlaceholder';
import { SceneStack } from '../r3f/testing/SceneStack';

import '../r3f/nodes/index';
import { settleLoads } from '../r3f/testing/settleLoads';

/** A PointLight2D whose cookie is an inline radial GradientTexture2D. */
const LIGHT_WITH_GRADIENT_COOKIE = `[gd_scene format=3]

[sub_resource type="Gradient" id="g"]
offsets = PackedFloat32Array(0.0111732, 0.636872)
colors = PackedColorArray(0.648926, 0.648926, 0.648926, 1, 0, 0, 0, 1)

[sub_resource type="GradientTexture2D" id="t"]
gradient = SubResource("g")
width = 64
height = 64
fill = 1
fill_from = Vector2(0.5, 0.5)

[node name="Root" type="Node2D"]

[node name="Torch" type="PointLight2D" parent="."]
color = Color(1, 0.466667, 0.0352941, 1)
energy = 2.0
texture = SubResource("t")
`;

/**
 * The cookie a light quad actually samples. A PointLight2D emits Godot's light
 * term through a ShaderMaterial rather than painting a textured quad on the
 * canvas, so the texture arrives as the `uCookie` uniform, not as `map`.
 */
function cookieOf(mesh: unknown): THREE.Texture | undefined {
  const material = (mesh as THREE.Mesh).material as THREE.ShaderMaterial;
  return material.uniforms?.uCookie?.value as THREE.Texture | undefined;
}

async function render(tscn: string) {
  const scene = new TscnParser().parse(tscn);
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace="2d" loader={fake.loader} scene={scene}>
      <NodeDispatcher nodes={scene.nodes} />
    </SceneStack>
  );
  await settleLoads();
  return renderer;
}

describe('useTexture2D — procedural cookies reach 2D canvas items', () => {
  it('gives a PointLight2D its GradientTexture2D cookie instead of a placeholder', async () => {
    const renderer = await render(LIGHT_WITH_GRADIENT_COOKIE);
    const meshes = renderer.scene.findAllByType('Mesh');
    expect(meshes.length).toBeGreaterThan(0);

    // The placeholder is a magenta plane with no cookie at all; the real light
    // quad samples the rasterised gradient.
    const cookie = cookieOf(meshes[0]!.instance);
    expect(cookie).toBeInstanceOf(THREE.DataTexture);
    const dataCookie = cookie as THREE.DataTexture;
    expect(dataCookie.image.width).toBe(64);
    expect(dataCookie.image.height).toBe(64);
  });

  it('rasterises ONE texture for every node pointing at the same gradient', async () => {
    // A scene aims many nodes at one cookie; a copy of the image per consumer costs
    // width x height x 4 bytes and a GPU upload each time. Each light's raw view is a
    // source-sharing clone, so one `Source` carries the texels.
    const renderer = await render(`[gd_scene format=3]

[sub_resource type="Gradient" id="g"]
offsets = PackedFloat32Array(0, 1)
colors = PackedColorArray(1, 1, 1, 1, 0, 0, 0, 1)

[sub_resource type="GradientTexture2D" id="t"]
gradient = SubResource("g")
width = 32
height = 32

[node name="Root" type="Node2D"]

[node name="A" type="PointLight2D" parent="."]
texture = SubResource("t")

[node name="B" type="PointLight2D" parent="."]
texture = SubResource("t")

[node name="C" type="PointLight2D" parent="."]
texture = SubResource("t")
`);
    const cookies = renderer.scene.findAllByType('Mesh').map((m) => cookieOf(m.instance));
    expect(cookies).toHaveLength(3);
    expect(new Set(cookies.map((cookie) => cookie!.source)).size).toBe(1);
  });

  it('keeps the shared texture usable after one consumer unmounts', async () => {
    // The cache owns it; a consumer that disposed on unmount would leave the
    // others sampling a freed buffer.
    const first = await render(LIGHT_WITH_GRADIENT_COOKIE);
    const shared = cookieOf(first.scene.findAllByType('Mesh')[0]!.instance)!;
    await first.unmount();

    const second = await render(LIGHT_WITH_GRADIENT_COOKIE);
    const after = cookieOf(second.scene.findAllByType('Mesh')[0]!.instance)!;
    expect(after.image).toBeTruthy();
    expect(shared.image).toBeTruthy();
  });

  it('still resolves a plain image reference through the async loader', async () => {
    const fake = createFakeResourceLoader();
    const tex = new THREE.Texture();
    // Shaped like the loader's hand-over (ADR-0044): sRGB-tagged at three's clamp default. The
    // light reads it raw, so its view is a clone of the same source and the entry keeps its tag.
    tex.colorSpace = THREE.SRGBColorSpace;
    (tex as unknown as { image: { width: number; height: number } }).image = {
      width: 8,
      height: 8,
    };
    fake.textures.seed('res://cookie.png', tex);
    const scene = new TscnParser().parse(`[gd_scene format=3]

[ext_resource type="Texture2D" path="res://cookie.png" id="1"]

[node name="Root" type="Node2D"]

[node name="Torch" type="PointLight2D" parent="."]
texture = ExtResource("1")
`);
    const renderer = await ReactThreeTestRenderer.create(
      <SceneStack workspace="2d" loader={fake.loader} scene={scene}>
        <NodeDispatcher nodes={scene.nodes} />
      </SceneStack>
    );
    await settleLoads();
    const cookie = cookieOf(renderer.scene.findAllByType('Mesh')[0]!.instance)!;
    expect(cookie.source).toBe(tex.source);
    expect(cookie.colorSpace).toBe(THREE.NoColorSpace);
    expect(tex.colorSpace).toBe(THREE.SRGBColorSpace);
  });
});

/**
 * The hook's own three branches, without a node type in the way: every case
 * above reaches it through PointLight2D, so a break anywhere in the 2D light
 * pipeline takes this hook's coverage down with it.
 */
describe('useTexture2D — reference forms', () => {
  const gradientResources: TscnInternalResource[] = [
    {
      id: 'Gradient_a',
      type: 'Gradient',
      data: { colors: 'PackedColorArray(1, 1, 1, 1, 0, 0, 0, 1)' },
    },
    {
      id: 'GradientTexture2D_a',
      type: 'GradientTexture2D',
      data: { gradient: 'SubResource("Gradient_a")', width: '16', height: '16' },
    },
  ];

  function withLoader(seeded?: { path: string; texture: THREE.Texture }) {
    const fake = createFakeResourceLoader();
    if (seeded) fake.textures.seed(seeded.path, seeded.texture);
    return function Wrapper({ children }: { children: ReactNode }) {
      return <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>;
    };
  }

  it('rasterises an inline GradientTexture2D with no file round trip', () => {
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("GradientTexture2D_a")', [], gradientResources)),
      { wrapper: withLoader() }
    );

    expect(result.current.texture).toBeInstanceOf(THREE.DataTexture);
    expect((result.current.texture as THREE.DataTexture).image.width).toBe(16);
    expect(result.current.missing).toBe(false);
  });

  it("reports the texture's image size", () => {
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("GradientTexture2D_a")', [], gradientResources)),
      { wrapper: withLoader() }
    );
    expect(result.current.size).toEqual({ width: 16, height: 16 });
  });

  it.each([
    ['GradientTexture2D', { width: '200', height: '120' }, { width: 200, height: 120 }],
    ['PlaceholderTexture2D', { size: 'Vector2(64, 48)' }, { width: 64, height: 48 }],
    ['GradientTexture1D', { width: '200' }, { width: 200, height: 1 }],
  ])('gives the placeholder and the declared size for a %s with no image', (type, data, size) => {
    const reference = referenceIn('SubResource("T")', [], [{ id: 'T', type, data }]);
    const { result } = renderHook(() => useTexture2D(reference), { wrapper: withLoader() });
    expect(result.current.texture).toBe(texture2DPlaceholder());
    expect(result.current).toMatchObject({ hasNoImage: true, missing: false });
    expect(result.current.size).toEqual(size);
  });

  describe.each(['NoiseTexture2D', 'GradientTexture2D'])('an atlas over an empty %s', (type) => {
    it.each(['direct', 'outer CanvasTexture', 'sheet CanvasTexture'])(
      'places the cell from its declared dimensions through %s',
      (wrapper) => {
        function ref(width: number, height: number, region = 'Rect2(0, 0, 0, 0)') {
          const resources: TscnInternalResource[] = [
            { id: 'sheet', type, data: { width: String(width), height: String(height) } },
            {
              id: 'cell',
              type: 'AtlasTexture',
              data: {
                atlas: wrapper === 'sheet CanvasTexture' ? 'SubResource("canvas")' : 'SubResource("sheet")',
                region,
              },
            },
            {
              id: 'canvas',
              type: 'CanvasTexture',
              data: {
                diffuse_texture:
                  wrapper === 'outer CanvasTexture' ? 'SubResource("cell")' : 'SubResource("sheet")',
              },
            },
          ];
          return referenceIn(
            wrapper === 'outer CanvasTexture' ? 'SubResource("canvas")' : 'SubResource("cell")',
            [],
            resources
          );
        }
        const { result, rerender } = renderHook((reference) => useTexture2D(reference), {
          wrapper: withLoader(),
          initialProps: ref(128, 64),
        });
        function check(x: number, y: number, w: number, h: number) {
          const { size, atlasCell } = result.current;
          expect(size).toEqual({ width: w, height: h });
          expect(atlasCell?.sheet).toBe(texture2DPlaceholder());
          expect(atlasCell?.sheetSize).toEqual({ width: 4, height: 4 });
          expect(atlasCell?.cell).toEqual({ x, y, w, h });
          expect(atlasCell?.region).toEqual({ x: 0, y: 0, w, h });
        }
        check(0, 0, 128, 64);
        rerender(ref(80, 48));
        check(0, 0, 80, 48);
        rerender(ref(128, 64, 'Rect2(0, 24, 0, 24)'));
        check(0, 24, 128, 24);
        rerender(ref(128, 64, 'Rect2(16, 0, 48, 0)'));
        check(16, 0, 48, 64);
        rerender(ref(128, 64, 'Rect2(0, 0, 32, 32)'));
        check(0, 0, 32, 32);
      }
    );
  });

  it('reports no size for no texture (edge case)', () => {
    const { result } = renderHook(() => useTexture2D(referenceIn(undefined, [], gradientResources)), {
      wrapper: withLoader(),
    });
    expect(result.current.size).toBeUndefined();
  });

  it('loads an ExtResource image through the resource pipeline', () => {
    const image = new THREE.Texture();
    const externalResources: TscnExternalResource[] = [
      { id: '1', type: 'Texture2D', path: 'res://cookie.png' },
    ];

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1")', externalResources, gradientResources)),
      { wrapper: withLoader({ path: 'res://cookie.png', texture: image }) }
    );

    expect(result.current.texture).toBe(image);
    expect(result.current.missing).toBe(false);
  });

  it('rasterises a GradientTexture2D wrapped in a CanvasTexture', () => {
    // Godot draws a CanvasTexture's `diffuse_texture`, whatever it is. A path resolver sees only a
    // diffuse that has a path, so an inline one resolves to nothing.
    const wrapped: TscnInternalResource[] = [
      ...gradientResources,
      {
        id: 'CanvasTexture_a',
        type: 'CanvasTexture',
        data: { diffuse_texture: 'SubResource("GradientTexture2D_a")' },
      },
    ];

    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("CanvasTexture_a")', [], wrapped)),
      {
        wrapper: withLoader(),
      }
    );

    expect(result.current.texture).toBeInstanceOf(THREE.DataTexture);
    expect((result.current.texture as THREE.DataTexture).image.width).toBe(16);
    expect(result.current.missing).toBe(false);
  });

  describe('an AtlasTexture cell for a reader that binds a CanvasTexture by its RID', () => {
    const region = { atlas: 'SubResource("GradientTexture2D_a")', region: 'Rect2(4, 2, 6, 5)' };
    const resources: TscnInternalResource[] = [
      ...gradientResources,
      { id: 'cell', type: 'AtlasTexture', data: region },
      { id: 'outer', type: 'CanvasTexture', data: { diffuse_texture: 'SubResource("cell")' } },
    ];
    const drawn = (id: string, sampling: 'canvas' | 'image') =>
      renderHook(
        () =>
          useTexture2D(referenceIn(`SubResource("${id}")`, [], resources), 'plain', undefined, {
            drawBase: true,
            sampling,
          }),
        { wrapper: withLoader() }
      ).result.current;

    it('is the whole sheet, at the size of the cell, inside a CanvasTexture', () => {
      const { texture, size, atlasCell, uncutAtlas } = drawn('outer', 'canvas');
      expect(imageSize(texture?.image)).toEqual({ width: 16, height: 16 });
      expect(size).toEqual({ width: 6, height: 5 });
      expect(atlasCell).toBeUndefined();
      expect(uncutAtlas?.region).toEqual({ x: 4, y: 2, width: 6, height: 5 });
    });

    it.each([
      ['with no CanvasTexture around it', 'cell', 'canvas'],
      ['for a reader that copies the pixels', 'outer', 'image'],
    ] as const)('is the cut cell %s', (_, id, sampling) => {
      const { texture, uncutAtlas } = drawn(id, sampling);
      expect(imageSize(texture?.image)).toEqual({ width: 6, height: 5 });
      expect(uncutAtlas).toBeUndefined();
    });

    it('keeps the reported size when the same atlas switches between drawing and copying', () => {
      const cell = {
        id: 'margined',
        type: 'AtlasTexture',
        data: { ...region, margin: 'Rect2(1, 2, 2, 3)' },
      };
      const ref = referenceIn('SubResource("margined")', [], [...gradientResources, cell]);
      const { result, rerender } = renderHook(
        (sampling: 'canvas' | 'image') =>
          useTexture2D(ref, 'plain', undefined, { drawBase: false, sampling }),
        { initialProps: 'canvas', wrapper: withLoader() }
      );
      const reported = { width: 8, height: 8 };
      expect(imageSize(result.current.texture?.image)).toEqual(reported);
      rerender('image');
      expect(result.current.size).toEqual(reported);
      expect(imageSize(result.current.texture?.image)).toEqual({ width: 6, height: 5 });
      rerender('canvas');
      expect(imageSize(result.current.texture?.image)).toEqual(reported);
    });
  });

  it('hands back the CanvasTexture it peeled, with its maps as references in its tables', () => {
    const wrapped: TscnInternalResource[] = [
      ...gradientResources,
      {
        id: 'CanvasTexture_a',
        type: 'CanvasTexture',
        data: {
          diffuse_texture: 'SubResource("GradientTexture2D_a")',
          normal_texture: 'SubResource("GradientTexture2D_a")',
          specular_shininess: '0.5',
        },
      },
    ];

    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("CanvasTexture_a")', [], wrapped)),
      {
        wrapper: withLoader(),
      }
    );

    expect(result.current.canvasTexture).toMatchObject({
      texture: { specularShininess: 0.5 },
      normalTexture: {
        ref: 'SubResource("GradientTexture2D_a")',
        resources: { externalResources: [], internalResources: wrapped },
      },
      specularTexture: null,
    });
  });

  it("hands back the CanvasTexture an AtlasTexture's atlas names", () => {
    // `atlas_texture.cpp:189`: the AtlasTexture draws its region through the CanvasTexture itself.
    const atlased: TscnInternalResource[] = [
      ...gradientResources,
      {
        id: 'CanvasTexture_a',
        type: 'CanvasTexture',
        data: {
          diffuse_texture: 'SubResource("GradientTexture2D_a")',
          normal_texture: 'SubResource("GradientTexture2D_a")',
        },
      },
      {
        id: 'AtlasTexture_a',
        type: 'AtlasTexture',
        data: { atlas: 'SubResource("CanvasTexture_a")', region: 'Rect2(0, 0, 8, 8)' },
      },
    ];

    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_a")', [], atlased)),
      {
        wrapper: withLoader(),
      }
    );

    expect(result.current.canvasTexture).toMatchObject({
      normalTexture: {
        ref: 'SubResource("GradientTexture2D_a")',
        resources: { externalResources: [], internalResources: atlased },
      },
      atlas: {
        texture: { region: { x: 0, y: 0, width: 8, height: 8 } },
        sheetSize: { width: 16, height: 16 },
      },
    });
  });

  it('hands back no CanvasTexture for a plain texture', () => {
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("GradientTexture2D_a")', [], gradientResources)),
      { wrapper: withLoader() }
    );
    expect(result.current.canvasTexture).toBeUndefined();
  });

  // A CanvasTexture's `diffuse_texture` can be an AtlasTexture. The atlas resolve against the
  // outer ref finds no atlas and hands back the whole sheet, so the unwrap runs first.
  it('crops an AtlasTexture that is reached through a CanvasTexture', () => {
    const sheet = new THREE.DataTexture(new Uint8Array(128 * 128 * 4), 128, 128);
    const externalResources: TscnExternalResource[] = [
      { id: '1', type: 'Texture2D', path: 'res://sheet.png' },
    ];
    const nested: TscnInternalResource[] = [
      {
        id: 'AtlasTexture_cell',
        type: 'AtlasTexture',
        data: { atlas: 'ExtResource("1")', region: 'Rect2(32, 32, 64, 64)' },
      },
      {
        id: 'CanvasTexture_atlas',
        type: 'CanvasTexture',
        data: { diffuse_texture: 'SubResource("AtlasTexture_cell")' },
      },
    ];

    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("CanvasTexture_atlas")', externalResources, nested)),
      { wrapper: withLoader({ path: 'res://sheet.png', texture: sheet }) }
    );

    expect(result.current.missing).toBe(false);
    // The whole sheet coming back unchanged is the failure this pins.
    expect(result.current.texture).not.toBe(sheet);
    expect((result.current.texture?.image as { width: number } | undefined)?.width).toBe(64);
  });

  it('reports a reference it cannot resolve as missing', () => {
    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("404")', [], gradientResources)),
      {
        wrapper: withLoader(),
      }
    );

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(true);
  });

  it('treats an absent reference as nothing to show, not as missing', () => {
    const { result } = renderHook(() => useTexture2D(referenceIn(undefined, [], gradientResources)), {
      wrapper: withLoader(),
    });

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(false);
  });
});

describe('useTexture2D — a NoiseTexture2D', () => {
  const noiseResources: TscnInternalResource[] = [
    { id: 'FastNoiseLite_a', type: 'FastNoiseLite', data: { frequency: '0.05' } },
    {
      id: 'NoiseTexture2D_a',
      type: 'NoiseTexture2D',
      data: { noise: 'SubResource("FastNoiseLite_a")', width: '16', height: '16' },
    },
    {
      id: 'AtlasTexture_cell',
      type: 'AtlasTexture',
      data: { atlas: 'SubResource("NoiseTexture2D_a")', region: 'Rect2(0, 0, 8, 8)' },
    },
  ];

  function withRunner(runner: JobRunner) {
    const fake = createFakeResourceLoader();
    const loader = withJobRunner(fake, runner);
    const requested: string[] = [];
    fake.textures.setRequestImpl((path) => requested.push(path));
    function Wrapper({ children }: { children: ReactNode }) {
      return <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>;
    }
    return { Wrapper, requested };
  }

  afterEach(() => {
    resetProceduralTextures();
  });

  beforeAll(async () => {
    await loadWorkerJobs();
  });

  it('holds its first image on the first commit, with no job and no file request', () => {
    const { runner, runs } = fakeJobRunner();
    const { Wrapper, requested } = withRunner(runner);
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("NoiseTexture2D_a")', [], noiseResources)),
      { wrapper: Wrapper }
    );

    expect(result.current).toMatchObject({
      texture: expect.any(THREE.DataTexture),
      missing: false,
      isArriving: false,
    });
    expect(runs).toEqual([]);
    expect(requested).toEqual([]);
  });

  it('keeps the declared sprite size and the shared 4 by 4 RID when the noise is unset', () => {
    const { runner, runs } = fakeJobRunner();
    const { Wrapper, requested } = withRunner(runner);
    const ref = referenceIn(
      'SubResource("sheet")',
      [],
      [{ id: 'sheet', type: 'NoiseTexture2D', data: { width: '48', height: '24' } }]
    );
    const { result } = renderHook(() => [useTexture2D(ref), useTexture2DRid(ref, 'plain')] as const, {
      wrapper: Wrapper,
    });
    const [sprite, sampler] = result.current;
    const size = { width: 48, height: 24 };
    expect(sprite).toMatchObject({ size, missing: false, isArriving: false, hasNoImage: true });
    expect(sampler).toMatchObject({ reportedSize: size, namesTexture: true, hasNoImage: true });
    expect(sprite.texture).toBe(texture2DPlaceholder());
    expect(sampler.texture).toBe(sprite.texture);
    expect(sampler.texture?.image).toMatchObject({ width: 4, height: 4 });
    expect(runs).toEqual([]);
    expect(requested).toEqual([]);
  });

  it('credits a small replacement to its own synchronous image before the first upload', async () => {
    let revision = 1;
    const recorder = new JobRecorder(() => revision);
    const jobs = recorder.view();
    const { runner, runs } = fakeJobRunner();
    const { Wrapper } = withRunner(runner);
    const value = { sceneGraph: null, panelId: 'texture', jobs };
    const { result, rerender } = renderHook((ref) => useTexture2D(ref), {
      initialProps: referenceIn('SubResource("NoiseTexture2D_a")', [], noiseResources),
      wrapper: ({ children }) => (
        <HierarchyProvider value={value}>
          <Wrapper>{children}</Wrapper>
        </HierarchyProvider>
      ),
    });
    revision++;
    rerender(
      referenceIn(
        'SubResource("other")',
        [],
        [
          { ...noiseResources[0]!, data: { seed: '93' } },
          { ...noiseResources[1]!, id: 'other' },
        ]
      )
    );
    expect(result.current.isArriving).toBe(false);
    expect(runs).toEqual([]);
    await Promise.resolve();
    const { data } = (result.current.texture as THREE.DataTexture).image;
    const now = performance.now();
    expect(jobs.upload(data!.buffer, data!.byteLength, now, now)?.revision).toBe(2);
    expect(recorder.snapshot()).toMatchObject({
      summary: { jobs: 2, stale: 1, uploads: 1 },
      jobs: [
        { deliveries: [{ revision: 1, staleMs: expect.any(Number), uploads: 0 }] },
        { attempts: [{ path: 'sync' }], deliveries: [{ revision: 2, staleMs: null, uploads: 1 }] },
      ],
    });
  });

  it('draws an atlas over a noise sheet on its first commit', () => {
    const { runner } = fakeJobRunner();
    const { Wrapper } = withRunner(runner);
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_cell")', [], noiseResources)),
      { wrapper: Wrapper }
    );

    expect(result.current).toMatchObject({ missing: false, isArriving: false });
    expect(result.current.texture).toBeInstanceOf(THREE.Texture);
  });

  it('counts the visible crop and each mip on the original job across seed and region edits', async () => {
    let revision = 1;
    const recorder = new JobRecorder(() => revision);
    const jobs = recorder.view();
    const { loader } = createFakeResourceLoader();
    function wrapper({ children }: { children: ReactNode }) {
      return (
        <HierarchyProvider value={{ sceneGraph: null, panelId: 'crop', jobs }}>
          <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>
        </HierarchyProvider>
      );
    }
    const { result, rerender, unmount } = renderHook(
      (resources) => useTexture2D(referenceIn('SubResource("AtlasTexture_cell")', [], resources)),
      { wrapper, initialProps: noiseResources }
    );
    const draw = () => {
      const { texture, atlasCell } = result.current;
      const levels = texture!.mipmaps as { data: Uint8Array }[];
      expect(levels.map((level) => level.data.byteLength)).toEqual([256, 64, 16, 4]);
      expect(levels[0]!.data.buffer).not.toBe((atlasCell!.sheet as THREE.DataTexture).image.data!.buffer);
      jobs.begin(revision);
      for (const { data } of levels) {
        const now = performance.now();
        const owner = jobs.upload(data.buffer, data.byteLength, now, now);
        expect(owner).not.toBeNull();
        jobs.sample(owner!);
      }
      jobs.drawn(revision);
    };
    draw();
    const first = result.current.atlasCell!.sheet;
    const second = [...noiseResources];
    second[0] = { ...second[0]!, data: { frequency: '0.05', seed: '93' } };
    revision++;
    rerender(second);
    await waitFor(() => expect(result.current.isArriving).toBe(false));
    expect(result.current.atlasCell!.sheet).not.toBe(first);
    draw();
    const sheet = result.current.atlasCell!.sheet;
    const moved = [...second];
    moved[2] = { ...second[2]!, data: { ...second[2]!.data, region: 'Rect2(4, 4, 8, 8)' } };
    revision++;
    rerender(moved);
    expect(result.current.atlasCell!.sheet).toBe(sheet);
    draw();
    unmount();
    await Promise.resolve();
    expect(recorder.snapshot()).toMatchObject({
      summary: { jobs: 2, attempts: 2, stale: 0, discarded: 0, uploads: 12, uploadBytes: 1020 },
      jobs: [
        { deliveries: [{ revision: 1, firstFrame: 1, uploads: 4 }] },
        { deliveries: [{ revision: 2, firstFrame: 2, uploads: 8 }] },
      ],
    });
  });
});

/**
 * An inline `AtlasTexture` cell in a plain Texture2D slot. Godot presents it as a texture of the
 * region's size, so the slot hands over one: a consumer sizes from `image.width`/`image.height`
 * and overwrites `repeat`/`offset`, so a pre-windowed shared sheet paints whole.
 */
describe('useTexture2D — inline AtlasTexture', () => {
  const externalResources: TscnExternalResource[] = [
    { id: '1_sheet', type: 'Texture2D', path: 'res://sheet.png' },
  ];
  const resources: TscnInternalResource[] = [
    {
      id: 'AtlasTexture_cell',
      type: 'AtlasTexture',
      data: { atlas: 'ExtResource("1_sheet")', region: 'Rect2(32, 32, 64, 64)' },
    },
    {
      id: 'AtlasTexture_orphan',
      type: 'AtlasTexture',
      data: { region: 'Rect2(0, 0, 8, 8)' },
    },
    {
      id: 'AtlasTexture_unknownsheet',
      type: 'AtlasTexture',
      data: { atlas: 'ExtResource("404")', region: 'Rect2(0, 0, 8, 8)' },
    },
    { id: 'CanvasTexture_sheet', type: 'CanvasTexture', data: { diffuse_texture: 'ExtResource("1_sheet")' } },
    {
      id: 'AtlasTexture_canvas',
      type: 'AtlasTexture',
      data: { atlas: 'SubResource("CanvasTexture_sheet")', region: 'Rect2(0, 0, 8, 8)' },
    },
  ];

  /** A 128x128 top-down sheet, as the alpha-border pass leaves one: red is x and green is y. */
  function sheet(): THREE.DataTexture {
    const data = new Uint8Array(128 * 128 * 4);
    for (let i = 0; i < 128 * 128; i += 1) data.set([i % 128, Math.floor(i / 128), 0, 255], i * 4);
    const texture = new THREE.DataTexture(data, 128, 128);
    texture.flipY = true;
    return texture;
  }

  /** The crop's size and its top-left texel's red and green, the sheet coordinates it came from. */
  function cropOf(texture: THREE.Texture | null) {
    const image = texture?.image as { data: Uint8Array; width: number; height: number };
    return { size: [image.width, image.height], topLeft: [image.data[0], image.data[1]] };
  }

  function withLoader(seeded?: { path: string; texture: THREE.Texture }) {
    const fake = createFakeResourceLoader();
    if (seeded) fake.textures.seed(seeded.path, seeded.texture);
    return function Wrapper({ children }: { children: ReactNode }) {
      return <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>;
    };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('crops the sheet to the region, at the region size', () => {
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_cell")', externalResources, resources)),
      { wrapper: withLoader({ path: 'res://sheet.png', texture: sheet() }) }
    );

    expect(cropOf(result.current.texture)).toEqual({ size: [64, 64], topLeft: [32, 32] });
    expect(result.current.missing).toBe(false);
  });

  it("reports the region and margin size Godot's getters give, not the sheet's", () => {
    const margined: TscnInternalResource[] = [
      ...resources,
      {
        id: 'AtlasTexture_margined',
        type: 'AtlasTexture',
        data: {
          atlas: 'ExtResource("1_sheet")',
          region: 'Rect2(96, 0, 32.5, 32)',
          margin: 'Rect2(8, 6, 16, 20)',
        },
      },
    ];
    const { result } = renderHook(
      () =>
        useTexture2DRid(
          referenceIn('SubResource("AtlasTexture_margined")', externalResources, margined),
          'plain'
        ).reportedSize,
      { wrapper: withLoader({ path: 'res://sheet.png', texture: sheet() }) }
    );

    expect(result.current).toEqual({ width: 48, height: 52 });
  });

  it('reports the sheet size on an axis whose region is zero', () => {
    const zeroWidth: TscnInternalResource[] = [
      ...resources,
      {
        id: 'AtlasTexture_zero',
        type: 'AtlasTexture',
        data: { atlas: 'ExtResource("1_sheet")', region: 'Rect2(0, 0, 0, 16)' },
      },
    ];
    const { result } = renderHook(
      () =>
        useTexture2DRid(
          referenceIn('SubResource("AtlasTexture_zero")', externalResources, zeroWidth),
          'plain'
        ).reportedSize,
      { wrapper: withLoader({ path: 'res://sheet.png', texture: sheet() }) }
    );

    expect(result.current).toEqual({ width: 128, height: 16 });
  });

  it('shares ONE crop between consumers of the same cell', () => {
    const wrapper = withLoader({ path: 'res://sheet.png', texture: sheet() });
    const first = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_cell")', externalResources, resources)),
      { wrapper }
    );
    const second = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_cell")', externalResources, resources)),
      { wrapper }
    );

    expect(first.result.current.texture).not.toBeNull();
    expect(second.result.current.texture).toBe(first.result.current.texture);
  });

  it('shows nothing — not a placeholder — while the sheet is still loading', () => {
    const { result } = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_cell")', externalResources, resources)),
      { wrapper: withLoader() }
    );

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(false);
  });

  it('reports an unresolvable or absent sheet as missing', () => {
    const wrapper = withLoader();
    const unknown = renderHook(
      () =>
        useTexture2D(referenceIn('SubResource("AtlasTexture_unknownsheet")', externalResources, resources)),
      { wrapper }
    );
    const orphan = renderHook(
      () => useTexture2D(referenceIn('SubResource("AtlasTexture_orphan")', externalResources, resources)),
      { wrapper }
    );

    expect(unknown.result.current.missing).toBe(true);
    expect(orphan.result.current.missing).toBe(true);
  });

  it("gives a slot read by RID the AtlasTexture's whole sheet, uncropped, and the cell's reported size", () => {
    const whole = sheet();
    const { result } = renderHook(
      () =>
        useTexture2DRid(
          referenceIn('SubResource("AtlasTexture_cell")', externalResources, resources),
          'plain'
        ),
      { wrapper: withLoader({ path: 'res://sheet.png', texture: whole }) }
    );

    expect(result.current).toEqual({
      texture: whole,
      missing: false,
      isArriving: false,
      namesTexture: true,
      reportedSize: { width: 64, height: 64 },
    });
  });

  it('gives a slot read by RID a plain image as it is (edge case)', () => {
    const image = sheet();
    const { result } = renderHook(
      () => useTexture2DRid(referenceIn('ExtResource("1_sheet")', externalResources, resources), 'plain'),
      {
        wrapper: withLoader({ path: 'res://sheet.png', texture: image }),
      }
    );

    expect(result.current).toEqual({
      texture: image,
      missing: false,
      isArriving: false,
      namesTexture: true,
      reportedSize: { width: 128, height: 128 },
    });
  });

  it('reports an unresolvable sheet behind a slot read by RID as missing (error case)', () => {
    const { result } = renderHook(
      () =>
        useTexture2DRid(
          referenceIn('SubResource("AtlasTexture_unknownsheet")', externalResources, resources),
          'plain'
        ),
      { wrapper: withLoader() }
    );

    expect(result.current).toEqual({ texture: null, missing: true, isArriving: false, namesTexture: true });
  });

  it.each(['CanvasTexture_sheet', 'AtlasTexture_canvas'])(
    'gives a slot read by RID no texture for %s, whose RID names a CanvasTexture',
    (id) => {
      const { result } = renderHook(
        () => useTexture2DRid(referenceIn(`SubResource("${id}")`, externalResources, resources), 'plain'),
        { wrapper: withLoader({ path: 'res://sheet.png', texture: sheet() }) }
      );

      expect(result.current).toEqual({
        texture: null,
        missing: false,
        isArriving: false,
        namesTexture: false,
      });
    }
  );
});

/**
 * The same cell saved as its own `.tres`, as Kenney's input-prompt packs ship every icon. The
 * ExtResource's `type=` routes the fetch to the `resource` bus, since the file is no image.
 */
describe('useTexture2D — .tres AtlasTexture', () => {
  const externalResources: TscnExternalResource[] = [
    { id: '1_atlas', type: 'AtlasTexture', path: 'res://icons/keyboard_arrow_left.tres' },
  ];

  // A Kenney-shaped file through the real `.tres` parser, its region sized to the fake sheet below.
  const atlasTres: ParsedResource = parseTresFile(`[gd_resource type="AtlasTexture" format=3]

[ext_resource type="Texture2D" path="res://sheet.png" id="1_tk63f"]

[resource]
atlas = ExtResource("1_tk63f")
region = Rect2(32, 32, 64, 64)
`);

  /** A 128x128 top-down sheet, as the alpha-border pass leaves one: red is x and green is y. */
  function sheet(): THREE.DataTexture {
    const data = new Uint8Array(128 * 128 * 4);
    for (let i = 0; i < 128 * 128; i += 1) data.set([i % 128, Math.floor(i / 128), 0, 255], i * 4);
    const texture = new THREE.DataTexture(data, 128, 128);
    texture.flipY = true;
    return texture;
  }

  /** The crop's size and its top-left texel's red and green, the sheet coordinates it came from. */
  function cropOf(texture: THREE.Texture | null) {
    const image = texture?.image as { data: Uint8Array; width: number; height: number };
    return { size: [image.width, image.height], topLeft: [image.data[0], image.data[1]] };
  }

  function withLoader() {
    const fake = createFakeResourceLoader();
    return {
      fake,
      Wrapper: function Wrapper({ children }: { children: ReactNode }) {
        return <ResourceLoaderProvider loader={fake.loader}>{children}</ResourceLoaderProvider>;
      },
    };
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('crops the sheet to the region, at the region size', () => {
    const { fake, Wrapper } = withLoader();
    fake.resources.seed('res://icons/keyboard_arrow_left.tres', atlasTres);
    fake.textures.seed('res://sheet.png', sheet());

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_atlas")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(cropOf(result.current.texture)).toEqual({ size: [64, 64], topLeft: [32, 32] });
    expect(result.current.missing).toBe(false);
  });

  it('shows nothing — not missing — while the .tres itself is still loading', () => {
    // Nothing seeded: the resource-bus request stays pending.
    const { Wrapper } = withLoader();

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_atlas")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(false);
  });

  it('reports a missing .tres file as missing', () => {
    const { fake, Wrapper } = withLoader();
    fake.resources.seed('res://icons/keyboard_arrow_left.tres', null);

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_atlas")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(true);
  });

  it('reports a .tres whose own header names a different resource type as missing', () => {
    const { fake, Wrapper } = withLoader();
    fake.resources.seed('res://icons/keyboard_arrow_left.tres', {
      resourceType: 'StyleBoxFlat',
      properties: {},
      extResources: [],
      subResources: [],
    });

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_atlas")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(true);
  });

  it('leaves an ExtResource declared some OTHER type to the ordinary image pipeline', () => {
    // The outer reference never reads as an atlas .tres, so it fails as any unloadable Texture2D
    // path does.
    const { Wrapper } = withLoader();
    const otherType: TscnExternalResource[] = [{ id: '1_box', type: 'StyleBoxFlat', path: 'res://box.tres' }];

    const { result } = renderHook(() => useTexture2D(referenceIn('ExtResource("1_box")', otherType, [])), {
      wrapper: Wrapper,
    });

    expect(result.current.texture).toBeNull();
  });

  it('reports a .tres AtlasTexture that names no atlas as missing, not a crash', () => {
    const { fake, Wrapper } = withLoader();
    fake.resources.seed(
      'res://icons/keyboard_arrow_left.tres',
      parseTresFile(`[gd_resource type="AtlasTexture" format=3]

[resource]
region = Rect2(0, 0, 8, 8)
`)
    );

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_atlas")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(result.current.texture).toBeNull();
    expect(result.current.missing).toBe(true);
  });
});

/** A procedural texture saved as its own `.tres`, which the scene names by `ExtResource`. */
describe('useTexture2D — a .tres procedural texture', () => {
  const externalResources: TscnExternalResource[] = [
    { id: '1_tex', type: 'Texture2D', path: 'res://textures/procedural.tres' },
  ];

  const GRADIENT_TRES = parseTresFile(`[gd_resource type="GradientTexture2D" format=3]

[sub_resource type="Gradient" id="Gradient_k2d7a"]
colors = PackedColorArray(1, 0, 0, 1, 0, 0, 1, 1)

[resource]
gradient = SubResource("Gradient_k2d7a")
width = 8
height = 4
`);

  const NOISE_TRES = parseTresFile(`[gd_resource type="NoiseTexture2D" format=3]

[sub_resource type="FastNoiseLite" id="FastNoiseLite_huop3"]

[resource]
width = 16
height = 16
noise = SubResource("FastNoiseLite_huop3")
`);

  function withLoader(runner: JobRunner = fakeJobRunner().runner) {
    const fake = createFakeResourceLoader();
    const loader = withJobRunner(fake, runner);
    const requested: string[] = [];
    fake.textures.setRequestImpl((path) => requested.push(path));
    function Wrapper({ children }: { children: ReactNode }) {
      return <ResourceLoaderProvider loader={loader}>{children}</ResourceLoaderProvider>;
    }
    return { fake, Wrapper, requested };
  }

  afterEach(() => {
    resetProceduralTextures();
  });

  it('rasterises a GradientTexture2D .tres against its own gradient', () => {
    const { fake, Wrapper, requested } = withLoader();
    fake.resources.seed('res://textures/procedural.tres', GRADIENT_TRES);

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_tex")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(result.current.texture).toBeInstanceOf(THREE.DataTexture);
    expect(result.current.texture!.image).toMatchObject({ width: 8, height: 4 });
    expect(result.current.missing).toBe(false);
    expect(requested).toEqual([]);
  });

  it('holds a NoiseTexture2D .tres on its first commit, with no job', async () => {
    await loadWorkerJobs();
    const { runner, runs } = fakeJobRunner();
    const { fake, Wrapper } = withLoader(runner);
    fake.resources.seed('res://textures/procedural.tres', NOISE_TRES);

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_tex")', externalResources, [])),
      { wrapper: Wrapper }
    );

    expect(result.current).toMatchObject({
      texture: expect.any(THREE.DataTexture),
      missing: false,
      isArriving: false,
    });
    expect(runs).toEqual([]);
  });

  it('reports a .tres of a texture type the previewer cannot build as missing (edge case)', () => {
    const { fake, Wrapper } = withLoader();
    fake.resources.seed(
      'res://textures/procedural.tres',
      parseTresFile(`[gd_resource type="MeshTexture" format=3]

[resource]
image_size = Vector2(64, 64)
`)
    );

    const { result } = renderHook(
      () => useTexture2D(referenceIn('ExtResource("1_tex")', externalResources, [])),
      {
        wrapper: Wrapper,
      }
    );

    expect(result.current).toEqual({ texture: null, missing: true, isArriving: false });
  });
});
