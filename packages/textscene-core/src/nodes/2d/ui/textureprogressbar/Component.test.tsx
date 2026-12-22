/**
 * `<TextureProgressBar>`: pins that the painter draws `texture_under`, `texture_progress` and
 * `texture_over` in that order (`texture_progress_bar.cpp`, `:439-482`) and picks the right shape per
 * `fill_mode`/`nine_patch_stretch`. `linearFill.test.ts`, `ninePatchProgress.test.ts` and
 * `radialFill.test.ts` prove the exact numbers.
 */

import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { TextureProgressBar } from './Component';
import { subResource } from '../../../../testing/subResource';
import { texture2DPlaceholder } from '../../../../resources/textures/texture2DPlaceholder';
import { AnimatedTextureContext } from '../../../../resources/textures/animatedtexture/context';
import { AnimatedTextureFrameSources } from '../../../../resources/textures/animatedtexture/FrameSources';
import { AnimatedTexturePlayers } from '../../../../resources/textures/animatedtexture/players';
import * as atlasBuild from '../../../../resources/textures/atlastexture/build';
import { patchedFragment } from '../../../../r3f/testing/patchedFragment';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import { emptyIcon } from '../../../../r3f/controls/native/testing/ownIcon';
import { controlNode, solveNode as emptySolveNode } from '../../../../r3f/controls/native/testing/solveNode';
import type { TextureProgressBarProperties } from './types';
import {
  UNSET_VIEWPORT_TEXTURE,
  UNSET_VIEWPORT_TEXTURE_REF,
} from '../../../../resources/textures/viewporttexture/unsetViewportTexture.testkit';

const UNDER = 'res://under.png';
const PROGRESS = 'res://progress.png';
const OVER = 'res://over.png';

function fakeTexture(w: number, h: number): THREE.Texture {
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: w, height: h };
  return tex;
}

const SCOPE = {
  externalResources: [
    { id: '1', type: 'Texture2D', path: UNDER },
    { id: '2', type: 'Texture2D', path: PROGRESS },
    { id: '3', type: 'Texture2D', path: OVER },
  ],
  internalResources: [],
};

function node(properties: Partial<TextureProgressBarProperties>): TscnNode {
  return controlNode('Bar', 'TextureProgressBar', { name: 'Bar', ...properties });
}

function solveNode(n: TscnNode): SolveNode {
  return { ...emptySolveNode(), path: n.name, node: n, resources: SCOPE };
}

const RECT: Rect2 = { x: 0, y: 0, w: 64, h: 16 };

type FillMesh = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;

function checkClockwise(mesh: FillMesh, x: number, y: number, width: number, height: number) {
  expect(mesh.material.map!.repeat.toArray()).toEqual([1, 1]);
  expect(mesh.material.map!.offset.toArray()).toEqual([0, 0]);
  const uv = mesh.geometry.getAttribute('uv');
  const points = [0, 1, 2, uv.count - 1].flatMap((i) => [uv.getX(i), uv.getY(i)]);
  const mid = x + width / 2;
  const right = x + width;
  const top = 1 - y;
  expect(points).toEqual([mid, top, right, top, right, top - height, mid, top - height / 2].map(Math.fround));
}

function seededLoader() {
  const fake = createFakeResourceLoader();
  fake.textures.seed(UNDER, fakeTexture(64, 16));
  fake.textures.seed(PROGRESS, fakeTexture(64, 16));
  fake.textures.seed(OVER, fakeTexture(64, 16));
  return fake.loader;
}

function bar(
  loader: ReturnType<typeof seededLoader>,
  properties: Partial<TextureProgressBarProperties>,
  tint?: NativeControlComponentProps['tint'],
  rect: Rect2 = RECT
) {
  return (
    <ResourceLoaderProvider loader={loader}>
      <SceneResourcesProvider internalResources={[]} externalResources={SCOPE.externalResources}>
        <TextureProgressBar
          {...painterEnv()}
          {...(tint ? { tint } : {})}
          solveNode={solveNode(node(properties))}
          rect={rect}
          renderOrder={0}
        />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

async function render(
  properties: Partial<TextureProgressBarProperties>,
  tint?: NativeControlComponentProps['tint'],
  rect: Rect2 = RECT
) {
  return ReactThreeTestRenderer.create(bar(seededLoader(), properties, tint, rect));
}

describe.each([false, true])('empty progress texture, nine patch %s', (ninePatchStretch) => {
  function scene(
    width: number,
    atlas?: Record<string, string>,
    value = 75,
    fillMode = 0,
    wrapProgress = false
  ) {
    const resources = ['under', 'progress', 'over'].flatMap((id) => {
      const sheet = subResource('NoiseTexture2D', id, { width: String(width), height: '48' });
      if (!atlas) return [sheet];
      return [sheet, subResource('AtlasTexture', id + 'Cell', { atlas: `SubResource("${id}")`, ...atlas })];
    });
    const texture = (id: string) => `SubResource("${id}${atlas ? 'Cell' : ''}")`;
    if (wrapProgress)
      resources.push(
        subResource('CanvasTexture', 'canvas', {
          diffuse_texture: texture('progress'),
          texture_filter: '2',
          texture_repeat: '1',
        })
      );
    const solved = solveNode(
      node({
        textureUnder: texture('under'),
        textureProgress: wrapProgress ? 'SubResource("canvas")' : texture('progress'),
        textureOver: texture('over'),
        value,
        fillMode,
        ninePatchStretch,
        textureFilter: 1,
        textureRepeat: 2,
        textureProgressOffset: { x: 2, y: 3 },
      })
    );
    return (
      <TextureProgressBar
        {...painterEnv()}
        solveNode={{ ...solved, resources: { externalResources: [], internalResources: resources } }}
        rect={{ x: 0, y: 0, w: 128, h: 48 }}
        renderOrder={0}
      />
    );
  }

  it.each([false, true])(
    'keeps the layers on the checker as their width changes (atlas %s)',
    async (onAtlas) => {
      const atlas = onAtlas ? {} : undefined;
      const renderer = await ReactThreeTestRenderer.create(scene(128, atlas));
      function check(width: number) {
        const layers = renderer.scene.findAllByType('Mesh');
        expect(layers).toHaveLength(3);
        layers.forEach(({ instance }, index) => {
          const mesh = instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
          const progress = index === 1;
          const map = mesh.material.map!;
          const u = (width * (progress ? 0.75 : 1)) / 4;
          if (ninePatchStretch) {
            expect(Array.from(mesh.geometry.getAttribute('uv').array)).toEqual([0, 1, u, 1, u, -11, 0, -11]);
          } else {
            expect(map.repeat.toArray()).toEqual(onAtlas || progress ? [u, 12] : [1, 1]);
            expect(map.offset.y).toBe(onAtlas || progress ? -11 : 0);
          }
          expect(map.source).toBe(texture2DPlaceholder().source);
          expect(map.magFilter).toBe(THREE.NearestFilter);
          expect(map.wrapS).toBe(THREE.RepeatWrapping);
        });
      }
      check(128);
      await renderer.update(scene(8, atlas));
      check(8);
      await renderer.unmount();
    }
  );

  it('draws each layer of a PlaceholderTexture2D at its declared size', async () => {
    const texture = 'SubResource("sheet")';
    const solved = solveNode(
      node({
        textureUnder: texture,
        textureProgress: texture,
        textureOver: texture,
        value: 100,
        ninePatchStretch,
      })
    );
    const internalResources = [subResource('PlaceholderTexture2D', 'sheet', { size: 'Vector2(64, 48)' })];
    const renderer = await ReactThreeTestRenderer.create(
      <TextureProgressBar
        {...painterEnv()}
        solveNode={{ ...solved, resources: { externalResources: [], internalResources } }}
        rect={RECT}
        renderOrder={0}
      />
    );
    const layers = renderer.scene
      .findAllByType('Mesh')
      .map(({ instance }) => instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>);
    expect(layers).toHaveLength(3);
    const drawn = ninePatchStretch ? RECT : { w: 64, h: 48 };
    for (const { geometry, material } of layers) {
      expect(material.map!.source).toBe(texture2DPlaceholder().source);
      geometry.computeBoundingBox();
      const { x, y } = geometry.boundingBox!.getSize(new THREE.Vector3());
      expect([x, y]).toEqual([drawn.w, drawn.h]);
    }
    await renderer.unmount();
  });

  it('draws each layer of a PlaceholderTexture2D of negative width over the box of the positive one', async () => {
    const texture = 'SubResource("sheet")';
    const internalResources = [subResource('PlaceholderTexture2D', 'sheet', { size: 'Vector2(-64, 48)' })];
    const layers = { textureUnder: texture, textureProgress: texture, textureOver: texture };
    const solved = solveNode(node({ ...layers, value: 100, ninePatchStretch }));
    const renderer = await ReactThreeTestRenderer.create(
      <TextureProgressBar
        {...painterEnv()}
        solveNode={{ ...solved, resources: { externalResources: [], internalResources } }}
        rect={RECT}
        renderOrder={0}
      />
    );
    const boxes = renderer.scene.findAllByType('Mesh').map(({ instance }) => {
      const mesh = instance as THREE.Mesh;
      mesh.updateWorldMatrix(true, false);
      const { min, max } = new THREE.Box3().setFromObject(mesh);
      return [min.x, max.x, max.y, min.y];
    });
    const drawn = ninePatchStretch ? RECT : { w: 64, h: 48 };
    expect(boxes).toEqual(Array(3).fill([0, drawn.w, 0, -drawn.h]));
    await renderer.unmount();
  });

  // renderer_canvas_render_rd.cpp:2564-2574, texture_progress_bar.cpp:258-263
  const wholeTexture = [0, 1, 1, 1, 1, 0, 0, 0];
  it.each([
    ['Vector2(0, 0)', wholeTexture, wholeTexture],
    ['Vector2(0, 30)', [0, 1, 0, 1, 0, -6.5, 0, -6.5], [0, 1, 0, 1, 0, -6.5, 0, -6.5]],
    ['Vector2(30, 0)', [0, 1, 7.5, 1, 7.5, 1, 0, 1], [0, 1, 1.875, 1, 1.875, 1, 0, 1]],
  ])('stretches a PlaceholderTexture2D of %s over the bar', async (size, underUv, quarterUv) => {
    const texture = 'SubResource("sheet")';
    const solved = solveNode(
      node({ textureUnder: texture, textureProgress: texture, value: 25, ninePatchStretch })
    );
    const internalResources = [subResource('PlaceholderTexture2D', 'sheet', { size })];
    const renderer = await ReactThreeTestRenderer.create(
      <TextureProgressBar
        {...painterEnv()}
        solveNode={{ ...solved, resources: { externalResources: [], internalResources } }}
        rect={RECT}
        renderOrder={0}
      />
    );
    const layers = renderer.scene
      .findAllByType('Mesh')
      .map(({ instance }) => instance as THREE.Mesh<THREE.BufferGeometry>);
    expect(layers).toHaveLength(ninePatchStretch ? 2 : 0);
    layers.forEach(({ geometry }, index) => {
      geometry.computeBoundingBox();
      expect(geometry.boundingBox!.max.toArray()).toEqual([index === 0 ? RECT.w : RECT.w / 4, RECT.h, 0]);
      expect(Array.from(geometry.getAttribute('uv').array)).toEqual(index === 0 ? underUv : quarterUv);
    });
    await renderer.unmount();
  });

  it.each([
    ['Rect2(0, 0, -0.5, 0)', [0, 1, 0, 1, 0, 0.75, 0, 0.75]],
    ['Rect2(0, 0, 0, -0.5)', [0, 1, 0.25, 1, 0.25, 1, 0, 1]],
    ['Rect2(0, 0, -0.5, -0.5)', [0.25, 0.5, 0.5, 0.5, 0.5, 0.25, 0.25, 0.25]],
  ] as const)('draws both outer layers when %s truncates the reported size', async (margin, expectedUv) => {
    const atlas = { region: 'Rect2(1, 2, 1, 1)', margin };
    const { ref, resources } = emptyIcon(atlas, 'NoiseTexture2D', [4, 4]);
    const solved = solveNode(node({ textureUnder: ref, textureOver: ref, ninePatchStretch }));
    const renderer = await ReactThreeTestRenderer.create(
      <TextureProgressBar
        {...painterEnv()}
        solveNode={{ ...solved, resources }}
        rect={RECT}
        renderOrder={0}
      />
    );
    const layers = renderer.scene.findAllByType('Mesh');
    expect(layers).toHaveLength(2);
    for (const { instance } of layers) {
      const mesh = instance as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
      expect(mesh.material.map!.source).toBe(texture2DPlaceholder().source);
      if (ninePatchStretch) {
        mesh.geometry.computeBoundingBox();
        expect(mesh.geometry.boundingBox!.max.toArray()).toEqual([RECT.w, RECT.h, 0]);
        expect(Array.from(mesh.geometry.getAttribute('uv').array)).toEqual(expectedUv);
      } else {
        expect(mesh.geometry.parameters).toMatchObject({ width: 1, height: 1 });
        expect(mesh.material.map!.repeat.toArray()).toEqual([0.25, 0.25]);
        expect(mesh.material.map!.offset.toArray()).toEqual([0.25, 0.25]);
      }
    }
    await renderer.unmount();
  });

  it('applies the outer CanvasTexture only to the wrapped layer', async () => {
    const atlas = { region: 'Rect2(2, 1, 32, 16)' };
    const renderer = await ReactThreeTestRenderer.create(scene(128, atlas, 75, 0, true));
    const meshes = renderer.scene
      .findAllByType('Mesh')
      .map(({ instance }) => instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>);
    expect(meshes.map(({ material }) => material.map!.wrapS)).toEqual([
      THREE.RepeatWrapping,
      THREE.ClampToEdgeWrapping,
      THREE.RepeatWrapping,
    ]);
    const { geometry, material } = meshes[1]!;
    expect(material.map!.magFilter).toBe(THREE.LinearFilter);
    if (ninePatchStretch) {
      expect(Array.from(geometry.getAttribute('uv').array)).toEqual([0, 1, 6, 1, 6, -3, 0, -3]);
    } else {
      expect(material.map!.repeat.toArray()).toEqual([6, 4]);
      expect(material.map!.offset.toArray()).toEqual([0, -3]);
    }
    await renderer.unmount();
  });

  it.each([4, 5, 8])(
    'uses the zero-size atlas fallback only for stretched full radial mode %s',
    async (mode) => {
      const region = 'Rect2(1, 2, 1, 1)';
      const atlas = { region, margin: 'Rect2(0, 0, -0.5, -0.5)' };
      const renderer = await ReactThreeTestRenderer.create(scene(4, atlas, 50, mode));
      const layers = () => renderer.scene.findAllByType('Mesh');
      expect(layers()).toHaveLength(2);
      await renderer.update(scene(4, atlas, 100, mode));
      expect(layers()).toHaveLength(ninePatchStretch ? 3 : 2);
      if (ninePatchStretch) {
        const fill = layers()[1]!.instance as THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
        expect(fill.geometry.parameters).toMatchObject({ width: 128, height: 48 });
        expect(fill.parent!.position.toArray()).toEqual([2, -3, 0]);
        expect(fill.material.map!.repeat.toArray()).toEqual([0.25, 0.25]);
        expect(fill.material.map!.offset.toArray()).toEqual([0.25, 0.25]);
      }
      for (const margin of ['Rect2(0, 0, -0.5, 0)', 'Rect2(0, 0, 0, -0.5)']) {
        await renderer.update(scene(4, { region, margin }, 100, mode));
        expect(layers()).toHaveLength(2);
      }
      await renderer.unmount();
    }
  );

  it('clips an offset fill to the atlas region and keeps the margin on each layer', async () => {
    const atlas = { region: 'Rect2(4, 8, 32, 16)', margin: 'Rect2(8, 4, 32, 8)' };
    const renderer = await ReactThreeTestRenderer.create(scene(128, atlas));
    const layers = renderer.scene.findAllByType('Mesh');
    expect(layers).toHaveLength(3);
    layers.forEach(({ instance }, index) => {
      const mesh = instance as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
      const scale = ninePatchStretch ? 2 : 1;
      const parent = ninePatchStretch ? mesh.parent!.parent! : mesh.parent!;
      expect(parent.position.toArray()).toEqual([
        8 * scale + (index === 1 ? 2 : 0),
        -4 * scale - (index === 1 ? 3 : 0),
        0,
      ]);
      if (ninePatchStretch) {
        expect(Array.from(mesh.geometry.getAttribute('uv').array)).toEqual([1, -1, 9, -1, 9, -5, 1, -5]);
      } else {
        expect(mesh.material.map!.repeat.toArray()).toEqual([8, 4]);
        expect(mesh.material.map!.offset.toArray()).toEqual([1, -5]);
      }
    });
    await renderer.unmount();
  });

  it('uses filter_clip on rectangles, leaving nine-patch and polygon coordinates alone', async () => {
    const atlas = { region: 'Rect2(1, 1, 2, 2)', filter_clip: 'true' };
    const renderer = await ReactThreeTestRenderer.create(scene(128, atlas));
    const clipped = () =>
      renderer.scene
        .findAllByType('Mesh')
        .map(({ instance }) =>
          patchedFragment((instance as THREE.Mesh).material as THREE.Material).includes('clamp(vMapUv')
        );
    expect(clipped()).toEqual([!ninePatchStretch, !ninePatchStretch, !ninePatchStretch]);
    await renderer.update(scene(128, atlas, 75, 4));
    expect(clipped()).toEqual([!ninePatchStretch, false, !ninePatchStretch]);
    await renderer.update(scene(128, atlas, 100, 4));
    expect(clipped()).toEqual([!ninePatchStretch, true, !ninePatchStretch]);
    await renderer.unmount();
  });

  it('maps polygon UVs to the raw atlas region and full radial draws to the rounded sheet', async () => {
    const atlas = { region: 'Rect2(4.5, 8.25, 32.5, 16.5)', margin: 'Rect2(1, 2, 2, 4)' };
    const renderer = await ReactThreeTestRenderer.create(scene(128, atlas, 50, 4));
    const mesh = () => renderer.scene.findAllByType('Mesh')[1]!.instance as FillMesh;
    const map = () => mesh().material.map!;
    expect(map().source).toBe(texture2DPlaceholder().source);
    const checkFan = () => checkClockwise(mesh(), 4.5 / 128, 8.25 / 48, 32.5 / 128, 16.5 / 48);
    checkFan();
    await renderer.update(scene(128, atlas, 100, 4));
    expect(map().repeat.toArray()).toEqual([8, 4]);
    expect(map().offset.toArray()).toEqual([1.125, -5.0625]);
    await renderer.update(scene(128, { region: atlas.region }, 75, 4));
    checkFan();
    await renderer.update(scene(128, atlas, 75, 4, true));
    expect(map().repeat.toArray()).toEqual([1, 1]);
    expect(map().offset.toArray()).toEqual([0, 0]);
    expect(Array.from(mesh().geometry.getAttribute('uv').array.slice(0, 4))).toEqual([0.5, 1, 1, 1]);
    await renderer.unmount();
  });

  it.each([
    ['Rect2(4, 8, 0, 16)', 4, 8, 0, 16],
    ['Rect2(4, 12, 32, 0)', 4, 12, 32, 0],
    ['Rect2(0, 0, 0, 0)', 0, 0, 0, 0],
  ] as const)('keeps zero polygon axes in %s', async (region, x, y, width, height) => {
    const renderer = await ReactThreeTestRenderer.create(scene(128, { region }, 50, 4));
    const mesh = renderer.scene.findAllByType('Mesh')[1]!.instance as FillMesh;
    checkClockwise(mesh, x / 128, y / 48, width / 128, height / 48);
    await renderer.unmount();
  });

  it.each([4, 5, 8])('dispatches decimal full and partial radial fills in mode %s', async (fillMode) => {
    const { ref, resources } = emptyIcon({ region: 'Rect2(1, 1, 2, 2)' }, 'GradientTexture2D', [4, 4]);
    const view = (value: number, radialFillDegrees = 360, step = 0.3) => {
      const solved = solveNode(
        node({
          textureProgress: ref,
          fillMode,
          value,
          maxValue: 0.9,
          step,
          radialFillDegrees,
          ninePatchStretch,
        })
      );
      return (
        <TextureProgressBar
          {...painterEnv()}
          solveNode={{ ...solved, resources }}
          rect={RECT}
          renderOrder={0}
        />
      );
    };
    const renderer = await ReactThreeTestRenderer.create(view(0.9));
    const check = (full: boolean) => {
      const mesh = renderer.scene.findByType('Mesh').instance as FillMesh;
      expect(mesh.geometry instanceof THREE.PlaneGeometry).toBe(full);
      if (full) {
        expect(mesh.material.map!.repeat.toArray()).toEqual([0.5, 0.5]);
        expect(mesh.material.map!.offset.toArray()).toEqual([0.25, 0.25]);
      } else {
        const uv = mesh.geometry.getAttribute('uv');
        expect(Math.min(...uv.array)).toBe(0.25);
        expect(Math.max(...uv.array)).toBe(0.75);
      }
    };
    check(true);
    await renderer.update(view(0.45, 360, 0));
    check(false);
    await renderer.update(view(0.9, 359.999985));
    check(true);
    await renderer.update(view(0.9, 359.999984));
    check(false);
    await renderer.unmount();
  });

  it('samples loaded and empty sheets alike for partial radial fills without cutting the cell', async ({
    onTestFinished,
  }) => {
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture');
    onTestFinished(() => crop.mockRestore());
    const view = (loaded: boolean, value: number) => {
      const internalResources = [
        subResource('Gradient', 'ramp'),
        subResource('GradientTexture2D', 'sheet', {
          width: '4',
          height: '4',
          gradient: loaded ? 'SubResource("ramp")' : undefined,
        }),
        subResource('AtlasTexture', 'cell', {
          atlas: 'SubResource("sheet")',
          region: 'Rect2(1, 0, 2, 2)',
          margin: 'Rect2(1, 1, 2, 2)',
        }),
      ];
      const solved = solveNode(
        node({
          textureProgress: 'SubResource("cell")',
          value,
          fillMode: 4,
          textureFilter: 2,
          ninePatchStretch,
        })
      );
      const resources = { internalResources, externalResources: [] };
      return (
        <TextureProgressBar
          {...painterEnv()}
          solveNode={{ ...solved, resources }}
          rect={RECT}
          renderOrder={0}
        />
      );
    };
    const renderer = await ReactThreeTestRenderer.create(view(false, 50));
    const mesh = () => renderer.scene.findByType('Mesh').instance as FillMesh;
    const check = () => {
      checkClockwise(mesh(), 0.25, 0, 0.5, 0.5);
      const positions = mesh().geometry.getAttribute('position');
      expect(positions.getX(1)).toBe(ninePatchStretch ? RECT.w : 4);
      expect(positions.getY(2)).toBe(ninePatchStretch ? RECT.h : 4);
      expect(mesh().material.map!.magFilter).toBe(THREE.LinearFilter);
    };
    check();
    expect(mesh().material.map!.source).toBe(texture2DPlaceholder().source);
    await renderer.update(view(true, 50));
    check();
    const sheet = mesh().material.map!.source;
    expect(sheet).not.toBe(texture2DPlaceholder().source);
    expect(crop).not.toHaveBeenCalled();
    await renderer.update(view(true, 100));
    expect(mesh().material.map!.source).not.toBe(sheet);
    expect(mesh().geometry).toBeInstanceOf(THREE.PlaneGeometry);
    await renderer.update(view(true, 50));
    expect(mesh().material.map!.source).toBe(sheet);
    check();
    await renderer.unmount();
  });
});

it.each([true, false])(
  'captures the animated sheet size for a radial polygon only at draw time (paused %s)',
  async (pause) => {
    const players = new AnimatedTexturePlayers();
    const internalResources = [
      subResource('GradientTexture2D', 'a', { width: '6', height: '6' }),
      subResource('GradientTexture2D', 'b', { width: '12', height: '3' }),
      subResource('AnimatedTexture', 'movie', {
        frames: '2',
        pause: String(pause),
        one_shot: 'true',
        'frame_0/texture': 'SubResource("a")',
        'frame_0/duration': '0.25',
        'frame_1/texture': 'SubResource("b")',
      }),
      subResource('AtlasTexture', 'cell', {
        atlas: 'SubResource("movie")',
        region: 'Rect2(0, 0, 1.5, 1.5)',
      }),
    ];
    const solved = solveNode(
      node({
        textureProgress: 'SubResource("cell")',
        value: 50,
        fillMode: 4,
        textureFilter: 1,
        ninePatchStretch: true,
      })
    );
    const resources = { internalResources, externalResources: [] };
    const scene = (side: number) => (
      <AnimatedTextureContext.Provider value={players}>
        <AnimatedTextureFrameSources players={players} />
        <TextureProgressBar
          {...painterEnv()}
          solveNode={{ ...solved, resources }}
          rect={{ x: 0, y: 0, w: side, h: side }}
          renderOrder={0}
        />
      </AnimatedTextureContext.Provider>
    );
    const renderer = await ReactThreeTestRenderer.create(scene(144));
    const mesh = () => renderer.scene.findByType('Mesh').instance as FillMesh;
    const gl = { properties: { get: () => ({}) }, initTexture() {} } as unknown as THREE.WebGLRenderer;
    players.draw(gl, 0, true);
    const geometry = mesh().geometry;
    expect(mesh().material.map!.image).toMatchObject({ width: 4, height: 4 });
    checkClockwise(mesh(), 0, 0, 0.25, 0.25);
    players.draw(gl, 1, true);
    const size = pause ? { width: 6, height: 6 } : { width: 12, height: 3 };
    expect(players.mounted.get()[0]!.size).toEqual(size);
    await renderer.update(scene(144));
    expect(mesh().geometry).toBe(geometry);
    checkClockwise(mesh(), 0, 0, 0.25, 0.25);
    await renderer.update(scene(150));
    checkClockwise(mesh(), 0, 0, 1.5 / size.width, 1.5 / size.height);
    await renderer.unmount();
  }
);

describe('<TextureProgressBar>', () => {
  it('draws all three layers, linear fill_mode, ratio > 0', async () => {
    const renderer = await render({
      textureUnder: 'ExtResource("1")',
      textureProgress: 'ExtResource("2")',
      textureOver: 'ExtResource("3")',
      fillMode: 0,
      value: 50,
    });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(3);
  });

  it('draws only the layers with a texture reference', async () => {
    const renderer = await render({ textureProgress: 'ExtResource("2")', fillMode: 0, value: 50 });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
  });

  it('draws under/over as a nine-patch mesh (still one Mesh each) when nine_patch_stretch is set', async () => {
    const renderer = await render({
      textureUnder: 'ExtResource("1")',
      textureOver: 'ExtResource("3")',
      ninePatchStretch: true,
      stretchMarginLeft: 4,
      stretchMarginTop: 4,
      stretchMarginRight: 4,
      stretchMarginBottom: 4,
    });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(2);
  });

  // texture_progress_bar.cpp:421 compares the texture, not the layer.
  it.each([
    ['ExtResource("2")', [6, -5]],
    ['ExtResource("4")', [6, -5]],
    ['ExtResource("1")', [0, 0]],
  ])(
    'moves a nine-patch under layer of %s by the progress offset where it shares the texture',
    async (textureUnder, corner) => {
      const sameFile = { ...SCOPE.externalResources[1]!, id: '4' };
      const resources = { ...SCOPE, externalResources: [...SCOPE.externalResources, sameFile] };
      const properties = {
        textureUnder,
        textureProgress: 'ExtResource("2")',
        textureProgressOffset: { x: 6, y: 5 },
        ninePatchStretch: true,
      };
      const renderer = await ReactThreeTestRenderer.create(
        <ResourceLoaderProvider loader={seededLoader()}>
          <TextureProgressBar
            {...painterEnv()}
            solveNode={{ ...solveNode(node(properties)), resources }}
            rect={RECT}
            renderOrder={0}
          />
        </ResourceLoaderProvider>
      );
      const under = renderer.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh;
      under.updateWorldMatrix(true, false);
      const { min, max } = new THREE.Box3().setFromObject(under);
      expect([min.x, max.y]).toEqual(corner);
      await renderer.unmount();
    }
  );

  it('draws the progress layer as a radial fan for FILL_CLOCKWISE at a partial ratio', async () => {
    const renderer = await render({ textureProgress: 'ExtResource("2")', fillMode: 4, value: 25 });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
  });

  it('draws the progress layer as a full quad for FILL_CLOCKWISE at ratio 1 (full circle)', async () => {
    const renderer = await render({ textureProgress: 'ExtResource("2")', fillMode: 4, value: 100 });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
  });

  it('draws nothing for the progress layer for FILL_CLOCKWISE at ratio 0', async () => {
    const renderer = await render({ textureProgress: 'ExtResource("2")', fillMode: 4, value: 0 });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('forwards renderOrder to every mesh it draws', async () => {
    const renderer = await render({
      textureUnder: 'ExtResource("1")',
      textureProgress: 'ExtResource("2")',
      textureOver: 'ExtResource("3")',
      fillMode: 0,
      value: 50,
    });
    for (const mesh of renderer.scene.findAllByType('Mesh')) {
      expect(mesh.instance.renderOrder).toBe(0);
    }
  });

  it('keeps drawing the same cropped progress texture when it re-renders with the same values', async () => {
    const loader = seededLoader();
    const properties = { textureProgress: 'ExtResource("2")', fillMode: 0, value: 50 };
    const renderer = await ReactThreeTestRenderer.create(bar(loader, properties));
    const mapOf = () =>
      ((renderer.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial)
        .map;
    const before = mapOf();
    await renderer.update(bar(loader, { ...properties }, undefined, { ...RECT }));
    expect(before).not.toBeNull();
    expect(mapOf()).toBe(before);
  });

  it('draws the cropped progress layer undecoded, as the layer it crops', async () => {
    const renderer = await render({ textureProgress: 'ExtResource("2")', fillMode: 0, value: 50 });
    const map = (
      (renderer.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial
    ).map!;

    expect(map.repeat.x).toBe(0.5);
    expect(map.colorSpace).toBe(THREE.NoColorSpace);
  });

  it('draws the under layer as one undecoded, clamped clone of the loaded texture', async () => {
    const fake = createFakeResourceLoader();
    const shared = fakeTexture(64, 16);
    fake.textures.seed(UNDER, shared);
    const renderer = await ReactThreeTestRenderer.create(
      bar(fake.loader, { textureUnder: 'ExtResource("1")' })
    );
    const map = (
      (renderer.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial
    ).map!;

    expect(map).not.toBe(shared);
    expect(map.source).toBe(shared.source);
    expect(map.colorSpace).toBe(THREE.NoColorSpace);
    expect([map.wrapS, map.wrapT]).toEqual([THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping]);
  });

  it('composes tint_under onto the walker tint, in linear space, for the under layer', async () => {
    const untinted = await render({ textureUnder: 'ExtResource("1")' });
    const tinted = await render(
      { textureUnder: 'ExtResource("1")', tintUnder: { r: 0.5, g: 0.2, b: 0.2, a: 1 } },
      painterTint({ r: 1, g: 1, b: 1, a: 1 })
    );
    const colorOf = (r: typeof untinted) =>
      (r.scene.findAllByType('Mesh')[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(colorOf(untinted).color.r).toBeCloseTo(1, 6);
    expect(colorOf(tinted).color.g).toBeLessThan(colorOf(untinted).color.g);
  });
});

/**
 * An unset ViewportTexture reports size 0 (`viewport.cpp:156-160`) yet samples the 4x4 placeholder.
 * Godot 4.6.3 draws no plain or radial layer for it, and stretches a nine-patch layer from the
 * placeholder's texels.
 */
describe('<TextureProgressBar> with layers that report size 0', () => {
  function sizelessBar(properties: Partial<TextureProgressBarProperties>) {
    const n = node(properties);
    const atlas = subResource('AtlasTexture', 'cell', {
      atlas: UNSET_VIEWPORT_TEXTURE_REF,
      region: 'Rect2(1, 1, 2, 2)',
    });
    const resources = { externalResources: [], internalResources: [UNSET_VIEWPORT_TEXTURE, atlas] };
    return (
      <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
        <TextureProgressBar
          {...painterEnv()}
          solveNode={{ ...solveNode(n), resources }}
          rect={RECT}
          renderOrder={0}
        />
      </ResourceLoaderProvider>
    );
  }

  const ALL_LAYERS = {
    textureUnder: UNSET_VIEWPORT_TEXTURE_REF,
    textureProgress: UNSET_VIEWPORT_TEXTURE_REF,
    textureOver: UNSET_VIEWPORT_TEXTURE_REF,
    value: 50,
  };

  it('draws no plain layer', async () => {
    const renderer = await ReactThreeTestRenderer.create(sizelessBar({ ...ALL_LAYERS, fillMode: 0 }));
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('draws no radial progress layer', async () => {
    const renderer = await ReactThreeTestRenderer.create(sizelessBar({ ...ALL_LAYERS, fillMode: 4 }));
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('keeps finite polygon UVs for an explicit cell on the zero-size viewport', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      sizelessBar({ textureProgress: 'SubResource("cell")', fillMode: 4, value: 50 })
    );
    const mesh = renderer.scene.findByType('Mesh').instance as FillMesh;
    checkClockwise(mesh, 0.25, 0.25, 0.5, 0.5);
    await renderer.unmount();
  });

  it('stretches each nine-patch layer from the whole placeholder, a half-filled one too', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      sizelessBar({ ...ALL_LAYERS, fillMode: 0, ninePatchStretch: true })
    );
    const layers = renderer.scene
      .findAllByType('Mesh')
      .map(({ instance }) => (instance as THREE.Mesh<THREE.BufferGeometry>).geometry);
    expect(layers).toHaveLength(3);
    for (const layer of layers) {
      expect(Array.from(layer.getAttribute('uv').array)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
    }
    await renderer.unmount();
  });
});
