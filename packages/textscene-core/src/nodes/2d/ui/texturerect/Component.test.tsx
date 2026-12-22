/**
 * `<TextureRect>` render contract, in the `@react-three/test-renderer` shape of
 * `nodes/2d/marker2d/Component.test.tsx`, with `sprite2d/Component.parity.test.tsx`'s texture
 * rig (a live provider, since `useResource` otherwise never leaves `pending`).
 */

import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import type { TscnNode } from '../../../../parser/types';
import type { Rect2 } from '../../../../godot/math/rect2';
import { nativeTheme } from '../../../../r3f/controls/native/nativeTheme';
import { controlSolverRegistry } from '../../../../r3f/controls/native/solverRegistry';
import { ControlCanvasWalker } from '../../../../r3f/controls/native/ControlCanvasWalker';
import { controlComponentRegistry } from '../../../../r3f/controls/ControlComponentRegistry';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import { parseTextureRect } from './parser';
import { TextureRect } from './Component';
import { TextureButton } from '../texturebutton/Component';
import { texture2DPlaceholder } from '../../../../resources/textures/texture2DPlaceholder';
import { patchedFragment } from '../../../../r3f/testing/patchedFragment';
import { subResource } from '../../../../testing/subResource';
import { TextureStretchMode } from '../../../../godot/scene/textureStretch';
import * as atlasBuild from '../../../../resources/textures/atlastexture/build';
import type { SolveNode } from '../../../../r3f/controls/native/solveTree';
import type { NativeControlComponentProps } from '../../../../r3f/controls/ControlComponentRegistry';
import { painterEnv, painterTint } from '../../../../r3f/controls/native/testing/painterProps';
import {
  controlNode,
  linkedTree,
  solveNode as emptySolveNode,
} from '../../../../r3f/controls/native/testing/solveNode';

const VIEWPORT: Rect2 = { x: 0, y: 0, w: 1152, h: 648 };
const THEME = nativeTheme(1);
const TEX = 'res://portrait.png';
const heading = { type: 'node', attributes: { type: 'TextureRect', name: 'Portrait' } };

function textureRectNode(raw: Record<string, string> = {}): TscnNode {
  return controlNode(
    'Portrait',
    'TextureRect',
    parseTextureRect(heading, { texture: 'ExtResource("1")', ...raw })
  );
}

/** The scene scope a painter resolves its own refs in: id `1` is the sheet. */
const SCOPE = {
  externalResources: [{ id: '1', type: 'Texture2D', path: TEX }],
  internalResources: [],
};

function solveNode(node: TscnNode): SolveNode {
  return { ...emptySolveNode(), path: node.name, node, resources: SCOPE };
}

/** A 320x160 texture, the same non-square size `nativeSolver.test.ts` uses. */
function fakeTexture(): THREE.Texture {
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 320, height: 160 };
  return tex;
}

interface RenderOptions {
  tint?: NativeControlComponentProps['tint'];
}

async function renderIsolated(raw: Record<string, string> = {}, rect: Rect2, options: RenderOptions = {}) {
  const fake = createFakeResourceLoader();
  fake.textures.seed(TEX, fakeTexture());
  const node = textureRectNode(raw);

  const tree = (
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[]}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
      >
        <TextureRect
          {...painterEnv()}
          {...(options.tint ? { tint: options.tint } : {})}
          solveNode={solveNode(node)}
          rect={rect}
          renderOrder={0}
        />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  return ReactThreeTestRenderer.create(tree);
}

describe.each([
  ['TextureRect', TextureRect],
  ['TextureButton', TextureButton],
] as const)('%s sampling a placeholder', (name, Painter) => {
  const button = Painter === TextureButton;
  const source = 'SubResource("sheet")';
  const rect = { x: 0, y: 0, w: 128, h: 64 };
  function scene(
    atlas?: Record<string, string>,
    {
      width = 128,
      height = 64,
      destination = rect,
      stretchMode = TextureStretchMode.STRETCH_SCALE as number,
      flip = false,
      repeat = 1,
      filter = 1,
      gradient = false,
      filled = false,
      canvas = '',
      canvasRepeat = 0,
      canvasFilter = 0,
    } = {}
  ) {
    const sheet = subResource(gradient ? 'GradientTexture2D' : 'NoiseTexture2D', 'sheet', {
      width: String(width),
      height: String(height),
      gradient: filled ? 'SubResource("gradient")' : undefined,
    });
    const resources = [sheet];
    if (filled) resources.push(subResource('Gradient', 'gradient'));
    const cell = 'SubResource("cell")';
    const wrapped = 'SubResource("canvas")';
    if (canvas)
      resources.push(
        subResource('CanvasTexture', 'canvas', {
          diffuse_texture: canvas === 'outside' && atlas ? cell : source,
          texture_filter: String(canvasFilter),
          texture_repeat: String(canvasRepeat),
        })
      );
    if (atlas)
      resources.push(
        subResource('AtlasTexture', 'cell', { atlas: canvas === 'inside' ? wrapped : source, ...atlas })
      );
    const node = controlNode('Icon', name, {
      [button ? 'textureNormal' : 'texture']: canvas === 'outside' ? wrapped : atlas ? cell : source,
      textureFilter: filter,
      textureRepeat: repeat,
      stretchMode,
      flipH: flip,
      flipV: flip,
    });
    const solved = { ...solveNode(node), resources: { internalResources: resources, externalResources: [] } };
    return <Painter {...painterEnv()} solveNode={solved} rect={destination} renderOrder={0} />;
  }

  function map(renderer: Awaited<ReturnType<typeof renderIsolated>>) {
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
    return (mesh.material as THREE.MeshBasicMaterial).map!;
  }

  it.each([false, true])('samples the right source pixels on size-only edits (atlas %s)', async (onAtlas) => {
    const atlas = onAtlas ? {} : undefined;
    const region = button || onAtlas;
    const renderer = await ReactThreeTestRenderer.create(scene(atlas));
    const first = map(renderer);
    expect(first.repeat.toArray()).toEqual(region ? [32, 16] : [1, 1]);
    expect(first.offset.toArray()).toEqual(region ? [0, -15] : [0, 0]);
    expect(first.source).toBe(texture2DPlaceholder().source);
    expect(first.magFilter).toBe(THREE.NearestFilter);
    expect(first.wrapS).toBe(THREE.ClampToEdgeWrapping);
    const release = vi.fn();
    first.addEventListener('dispose', release);
    await renderer.update(scene(atlas));
    expect(map(renderer)).toBe(first);
    expect(release).not.toHaveBeenCalled();
    await renderer.update(scene(atlas, { width: 8, height: 8 }));
    expect(map(renderer).repeat.toArray()).toEqual(region ? [2, 2] : [1, 1]);
    expect(map(renderer).source).toBe(first.source);
    await renderer.unmount();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])(
    'draws only the outer atlas region through a CanvasTexture (gradient %s)',
    async (gradient) => {
      const outside = { gradient, canvas: 'outside' };
      const inside = { gradient, canvas: 'inside' };
      const renderer = await ReactThreeTestRenderer.create(scene({}, outside));
      const check = (repeat: number[], offset: number[]) => {
        const texture = map(renderer);
        expect(texture.source).toBe(texture2DPlaceholder().source);
        expect(texture.repeat.toArray()).toEqual(repeat);
        expect(texture.offset.toArray()).toEqual(offset);
      };
      check(button ? [32, 16] : [1, 1], button ? [0, -15] : [0, 0]);
      await renderer.update(scene({}, inside));
      check([32, 16], [0, -15]);
      const atlas = { region: 'Rect2(2, 1, 8, 4)', filter_clip: 'true' };
      await renderer.update(scene(atlas, inside));
      check([2, 1], [0.5, -0.25]);
      await renderer.update(scene(atlas, outside));
      check(button ? [2, 1] : [1, 1], [0, 0]);
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh;
      expect(patchedFragment(mesh.material as THREE.Material)).not.toContain('clamp(vMapUv');
      await renderer.unmount();
    }
  );

  it('applies the placeholder CanvasTexture sampler after the control and tile settings', async () => {
    const options = { canvas: 'outside', canvasFilter: 2, canvasRepeat: 2 };
    const renderer = await ReactThreeTestRenderer.create(scene(undefined, options));
    expect(map(renderer).magFilter).toBe(THREE.LinearFilter);
    expect(map(renderer).wrapS).toBe(THREE.RepeatWrapping);
    await renderer.update(scene({}, { ...options, canvas: 'inside' }));
    expect(map(renderer).magFilter).toBe(THREE.LinearFilter);
    expect(map(renderer).wrapS).toBe(THREE.RepeatWrapping);
    await renderer.update(
      scene({}, { ...options, stretchMode: TextureStretchMode.STRETCH_TILE, canvasRepeat: 1 })
    );
    expect(map(renderer).wrapS).toBe(THREE.ClampToEdgeWrapping);
    await renderer.update(scene({}, { canvas: 'outside' }));
    expect(map(renderer).magFilter).toBe(THREE.NearestFilter);
    expect(map(renderer).wrapS).toBe(THREE.ClampToEdgeWrapping);
    await renderer.unmount();
  });

  it('tiles a direct texture but uses the inherited sampler for a tiled atlas', async () => {
    const options = { stretchMode: TextureStretchMode.STRETCH_TILE, width: 8, height: 8 };
    const renderer = await ReactThreeTestRenderer.create(scene(undefined, options));
    expect(map(renderer).repeat.toArray()).toEqual([32, 16]);
    expect(map(renderer).wrapS).toBe(THREE.RepeatWrapping);
    await renderer.update(scene({ region: 'Rect2(1, 2, 0, 4)' }, options));
    expect(map(renderer).repeat.toArray()).toEqual([2, 1]);
    expect(map(renderer).offset.toArray()).toEqual([0.25, -0.5]);
    expect(map(renderer).wrapS).toBe(THREE.ClampToEdgeWrapping);
    await renderer.unmount();
  });

  it.each(['', 'inside'])('stretches the cell of a tiled atlas (CanvasTexture %s)', async (canvas) => {
    const cell = { region: 'Rect2(2, 1, 8, 4)' };
    const options = { stretchMode: TextureStretchMode.STRETCH_TILE, gradient: true, filled: true, canvas };
    const renderer = await ReactThreeTestRenderer.create(scene(cell, options));
    // `AtlasTexture::draw_rect` never passes `p_tile` on (atlas_texture.cpp:166-178).
    expect(map(renderer).image).toMatchObject({ width: 8, height: 4 });
    expect(map(renderer).repeat.toArray()).toEqual([1, 1]);
    expect(map(renderer).offset.toArray()).toEqual([0, 0]);
    expect(map(renderer).wrapS).toBe(THREE.ClampToEdgeWrapping);
    await renderer.update(scene(cell, { ...options, flip: true }));
    expect(map(renderer).repeat.toArray()).toEqual([-1, -1]);
    await renderer.update(scene(undefined, { ...options, width: 32, height: 32 }));
    expect(map(renderer).repeat.toArray()).toEqual([4, 2]);
    expect(map(renderer).wrapS).toBe(THREE.RepeatWrapping);
    await renderer.unmount();
  });

  it('uses the normal cell texture again when an empty gradient gets its source', async () => {
    const cell = { region: 'Rect2(2, 1, 8, 4)' };
    const empty = () => scene(cell, { gradient: true });
    const renderer = await ReactThreeTestRenderer.create(empty());
    expect(map(renderer).repeat.toArray()).toEqual([2, 1]);
    expect(map(renderer).offset.toArray()).toEqual([0.5, -0.25]);
    await renderer.update(scene(cell, { gradient: true, filled: true }));
    expect(map(renderer).image).toMatchObject({ width: 8, height: 4 });
    expect(map(renderer).repeat.toArray()).toEqual([1, 1]);
    expect(map(renderer).offset.toArray()).toEqual([0, 0]);
    await renderer.update(empty());
    expect(map(renderer).source).toBe(texture2DPlaceholder().source);
    expect(map(renderer).repeat.toArray()).toEqual([2, 1]);
    await renderer.unmount();
  });

  it('clips the destination to a flipped cell and samples the offset on the sheet', async () => {
    const atlas = { region: 'Rect2(1.5, 2.5, 8, 4)', margin: 'Rect2(1, 1, 8, 4)' };
    const renderer = await ReactThreeTestRenderer.create(scene(atlas, { flip: true, repeat: 3 }));
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.PlaneGeometry>;
    expect(mesh.geometry.parameters).toMatchObject({ width: 64, height: 32 });
    expect(mesh.parent!.position.toArray()).toEqual([56, -24, 0]);
    expect(map(renderer).repeat.toArray()).toEqual([-2, -1]);
    expect(map(renderer).offset.toArray()).toEqual([2.375, 0.375]);
    expect(map(renderer).wrapS).toBe(THREE.MirroredRepeatWrapping);
    await renderer.unmount();
  });

  it.each([
    ['Rect2(0, 0, 4, 1)', 'Rect2(0, 0, 0.75, 0)', [1, 0.25], [0, 0.75]],
    ['Rect2(0, 0, 4, 4)', 'Rect2(0, 0, 0, 0.75)', [1, 1], [0, 0]],
    ['Rect2(0.5, 0.25, 4, 0)', 'Rect2(0, 0, -0.25, 1.75)', [0.75, 1], [0.125, -0.0625]],
    ['Rect2(0, 0, 0, 4)', 'Rect2(0, 0, 1.75, -0.25)', [1, 0.75], [0, 0.25]],
  ] as const)(
    'stretches %s with fractional margin %s to the full rect',
    async (region, margin, repeat, offset) => {
      const destination = { x: 0, y: 0, w: 152, h: 152 };
      const renderer = await ReactThreeTestRenderer.create(
        scene({ region, margin }, { width: 4, height: 4, gradient: true, destination })
      );
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.PlaneGeometry>;
      expect(mesh.geometry.parameters).toMatchObject({ width: 152, height: 152 });
      expect(map(renderer).repeat.toArray()).toEqual(repeat);
      expect(map(renderer).offset.toArray()).toEqual(offset);
      await renderer.unmount();
    }
  );

  it.each([true, false])(
    'stretches the region when both reported extents truncate to zero (gradient %s)',
    async (gradient) => {
      const destination = { x: 0, y: 0, w: 152, h: 152 };
      const options = { width: 4, height: 4, gradient, destination };
      const region = 'Rect2(0, 0, 1, 1)';
      const renderer = await ReactThreeTestRenderer.create(
        scene({ region, margin: 'Rect2(0, 0, -0.5, -0.5)' }, options)
      );
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.PlaneGeometry>;
      expect(mesh.geometry.parameters).toMatchObject({ width: 152, height: 152 });
      expect(map(renderer).source).toBe(texture2DPlaceholder().source);
      expect(map(renderer).repeat.toArray()).toEqual([0.25, 0.25]);
      expect(map(renderer).offset.toArray()).toEqual([0, 0.75]);
      for (const margin of ['Rect2(0, 0, -0.5, 0)', 'Rect2(0, 0, 0, -0.5)']) {
        await renderer.update(scene({ region, margin }, options));
        expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
      }
      await renderer.unmount();
    }
  );

  it.each([false, true])('fits the stored atlas extents to the control (vertical %s)', async (vertical) => {
    const options = {
      destination: { x: 0, y: 0, w: 144, h: 144 },
      stretchMode: TextureStretchMode.STRETCH_KEEP_ASPECT,
      width: 4,
      height: 4,
    };
    const view = (size: number, pad: number) =>
      scene(
        {
          region: vertical ? `Rect2(0, 0, 1, ${size})` : `Rect2(0, 0, ${size}, 1)`,
          margin: vertical ? `Rect2(0, 0, 0, ${pad})` : `Rect2(0, 0, ${pad}, 0)`,
        },
        options
      );
    const renderer = await ReactThreeTestRenderer.create(view(4, -1e-7));
    const check = (pixels: number, repeat: number) => {
      const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.PlaneGeometry>;
      expect(mesh.geometry.parameters).toMatchObject(
        vertical ? { width: pixels, height: 144 } : { width: 144, height: pixels }
      );
      expect(map(renderer).repeat.toArray()).toEqual(vertical ? [0.25, repeat] : [repeat, 0.25]);
    };
    check(36, 1);
    await renderer.update(view(4, -2e-7));
    check(48, 0.75);
    await renderer.update(view(3.9999999, 0));
    check(36, 1);
    await renderer.update(view(3.9999998, 0));
    check(48, 0.75);
    await renderer.unmount();
  });

  // A negative size mirrors at the same position, renderer_canvas_cull.cpp:1542-1549,1638-1653.
  it.each([
    [TextureStretchMode.STRETCH_KEEP, 0, 0],
    [TextureStretchMode.STRETCH_KEEP_CENTERED, 88, 16],
  ])('keeps a placeholder of negative width in place under stretch mode %s', async (stretchMode, x, y) => {
    const props = { [button ? 'textureNormal' : 'texture']: source, stretchMode };
    const solved = {
      ...solveNode(controlNode('Icon', name, props)),
      resources: {
        internalResources: [subResource('PlaceholderTexture2D', 'sheet', { size: 'Vector2(-48, 32)' })],
        externalResources: [],
      },
    };
    const renderer = await ReactThreeTestRenderer.create(
      <Painter {...painterEnv()} solveNode={solved} rect={rect} renderOrder={0} />
    );
    const mesh = renderer.scene.findByType('Mesh').instance as THREE.Mesh<THREE.PlaneGeometry>;
    mesh.updateWorldMatrix(true, false);
    const box = new THREE.Box3().setFromObject(mesh);
    expect([box.min.x, box.max.x, box.max.y, box.min.y]).toEqual([x, x + 48, 0 - y, -32 - y]);
    // The TextureButton's region is negative too, so its two mirrors cancel.
    const isMirrored = map(renderer).repeat.x * mesh.matrixWorld.elements[0]! < 0;
    expect(isMirrored).toBe(!button);
    await renderer.unmount();
  });

  it('applies the aspect crop before placing a cell and skips crops wholly in its margin', async () => {
    const options = { stretchMode: TextureStretchMode.STRETCH_KEEP_ASPECT_COVERED };
    const cell = { region: 'Rect2(4, 8, 8, 8)' };
    const renderer = await ReactThreeTestRenderer.create(scene(cell, options));
    expect(map(renderer).repeat.toArray()).toEqual([2, 1]);
    expect(map(renderer).offset.toArray()).toEqual([1, -2.5]);
    await renderer.update(scene({ ...cell, margin: 'Rect2(0, 0, 0, 32)' }, options));
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
    await renderer.unmount();
  });

  it('never crops a large cell out of the checker', async () => {
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
    try {
      const renderer = await ReactThreeTestRenderer.create(scene({ region: 'Rect2(0, 0, 4096, 2048)' }));
      expect(crop).not.toHaveBeenCalled();
      expect(map(renderer).source).toBe(texture2DPlaceholder().source);
      await renderer.unmount();
    } finally {
      crop.mockRestore();
    }
  });

  it('clips filtered samples to the current cell without changing the shared image', async () => {
    const cell = { region: 'Rect2(1, 1, 2, 2)' };
    const clipped = { ...cell, filter_clip: 'true' };
    const renderer = await ReactThreeTestRenderer.create(scene(cell, { filter: 2 }));
    const material = () =>
      (renderer.scene.findByType('Mesh').instance as THREE.Mesh).material as THREE.MeshBasicMaterial;
    const plain = material().customProgramCacheKey();
    expect(patchedFragment(material())).not.toContain('uniform mat3 mapTransform;');
    await renderer.update(scene(clipped, { filter: 2 }));
    const key = material().customProgramCacheKey();
    expect(key).not.toBe(plain);
    const fragment = patchedFragment(material());
    expect(fragment).toContain('uniform mat3 mapTransform;');
    expect(fragment).toContain('0.5 / vec2(textureSize(map, 0))');
    expect(fragment).toContain('clamp(vMapUv');
    expect(map(renderer).source).toBe(texture2DPlaceholder().source);
    expect(map(renderer).repeat.toArray()).toEqual([0.5, 0.5]);
    await renderer.update(scene({ ...clipped, region: 'Rect2(0, 0, 128, 64)' }, { filter: 2, flip: true }));
    expect(material().customProgramCacheKey()).toBe(key);
    expect(map(renderer).source).toBe(texture2DPlaceholder().source);
    expect(map(renderer).repeat.toArray()).toEqual([-32, -16]);
    await renderer.update(scene(cell, { filter: 2 }));
    expect(material().customProgramCacheKey()).toBe(plain);
    await renderer.unmount();
  });
});

describe('<TextureRect> resolves its texture in its OWN scene scope', () => {
  /**
   * An instanced node carries its sub-scene's resource pools, which `buildSolveTree` resolves,
   * while the ambient `SceneResourcesProvider` holds the top scene's. Reading the ambient one
   * resolves `ExtResource("1")` against the wrong pool, and the texture never draws.
   */
  it('draws a texture the ambient provider does not carry', async () => {
    const fake = createFakeResourceLoader();
    fake.textures.seed(TEX, fakeTexture());
    const node = textureRectNode();
    const own = {
      ...solveNode(node),
      resources: {
        externalResources: [{ id: '1', type: 'Texture2D', path: TEX }],
        internalResources: [],
      },
    };

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider internalResources={[]} externalResources={[]}>
          <TextureRect
            {...painterEnv()}
            solveNode={own}
            rect={{ x: 0, y: 0, w: 64, h: 32 }}
            renderOrder={0}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(1);
  });
});

describe('<TextureRect> (isolated painter contract)', () => {
  it('draws nothing when no texture is referenced', async () => {
    const renderer = await renderIsolated({ texture: '' }, { x: 0, y: 0, w: 64, h: 32 });
    expect(renderer.scene.findAllByType('Mesh')).toHaveLength(0);
  });

  it('maps the loaded texture onto exactly one quad, cloned rather than the shared cached instance', async () => {
    const fake = createFakeResourceLoader();
    const cached = fakeTexture();
    fake.textures.seed(TEX, cached);
    const node = textureRectNode();

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
        >
          <TextureRect
            {...painterEnv()}
            solveNode={solveNode(node)}
            rect={{ x: 0, y: 0, w: 300, h: 100 }}
            renderOrder={0}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );

    const meshes = renderer.scene.findAllByType('Mesh');
    expect(meshes).toHaveLength(1);
    const material = (meshes[0]!.instance as THREE.Mesh).material as THREE.MeshBasicMaterial;
    expect(material.map).not.toBeNull();
    // Cloned, not the cached instance `useResource` handed out: per-consumer filter, wrap,
    // repeat and offset must never reach siblings sharing that texture.
    expect(material.map).not.toBe(cached);
  });

  it('STRETCH_SCALE (default): the quad fills the FULL control rect', async () => {
    const renderer = await renderIsolated({}, { x: 0, y: 0, w: 300, h: 100 });
    const mesh = renderer.scene.findByType('Mesh');
    const geometry = (mesh.instance as THREE.Mesh).geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(300);
    expect(geometry.parameters.height).toBe(100);
  });

  it("STRETCH_KEEP (2): the quad is the texture's OWN intrinsic size, top-left", async () => {
    const renderer = await renderIsolated({ stretch_mode: '2' }, { x: 0, y: 0, w: 300, h: 100 });
    const mesh = renderer.scene.findByType('Mesh');
    const geometry = (mesh.instance as THREE.Mesh).geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(320);
    expect(geometry.parameters.height).toBe(160);
    const group = renderer.scene.findByType('Group');
    expect(group.instance.position.x).toBeCloseTo(0);
    expect(group.instance.position.y).toBeCloseTo(0);
  });

  it('STRETCH_KEEP_CENTERED (3): the drawn-image offset positions an outer group (can go negative)', async () => {
    const renderer = await renderIsolated({ stretch_mode: '3' }, { x: 0, y: 0, w: 300, h: 100 });
    // offset = ((300,100)-(320,160))/2 = (-10,-30); three's Y negates once.
    const group = renderer.scene.findByType('Group');
    expect(group.instance.position.x).toBeCloseTo(-10);
    expect(group.instance.position.y).toBeCloseTo(30);
  });

  it('maps texture_filter NEAREST (1) to THREE.NearestFilter', async () => {
    const renderer = await renderIsolated({ texture_filter: '1' }, { x: 0, y: 0, w: 64, h: 32 });
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.map!.magFilter).toBe(THREE.NearestFilter);
    expect(material.map!.minFilter).toBe(THREE.NearestFilter);
  });

  it('an absent texture_filter (PARENT_NODE) resolves to LinearFilter, the CanvasItem root default', async () => {
    const renderer = await renderIsolated({}, { x: 0, y: 0, w: 64, h: 32 });
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.map!.magFilter).toBe(THREE.LinearFilter);
  });

  it('maps texture_repeat ENABLED (2) to THREE.RepeatWrapping', async () => {
    const renderer = await renderIsolated({ texture_repeat: '2' }, { x: 0, y: 0, w: 64, h: 32 });
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.map!.wrapS).toBe(THREE.RepeatWrapping);
  });

  it('an absent texture_repeat (PARENT_NODE) resolves to ClampToEdgeWrapping, the CanvasItem root default', async () => {
    const renderer = await renderIsolated({}, { x: 0, y: 0, w: 64, h: 32 });
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.map!.wrapS).toBe(THREE.ClampToEdgeWrapping);
  });

  it('flip_h mirrors the UV in place (negative repeat.x, offset shifted to compensate)', async () => {
    const renderer = await renderIsolated({ flip_h: 'true' }, { x: 0, y: 0, w: 300, h: 100 });
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.map!.repeat.x).toBeCloseTo(-1);
    expect(material.map!.offset.x).toBeCloseTo(1);
  });

  it('STRETCH_TILE (1) composed with flip_h: repeat magnitude equals the tile count, mirrored', async () => {
    const renderer = await renderIsolated(
      { stretch_mode: '1', flip_h: 'true' },
      { x: 0, y: 0, w: 300, h: 100 }
    );
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    // tile repeat = 300/320 = 0.9375, mirrored: repeat -0.9375, offset 0.9375.
    expect(material.map!.repeat.x).toBeCloseTo(-0.9375);
    expect(material.map!.offset.x).toBeCloseTo(0.9375);
    expect(material.map!.wrapS).toBe(THREE.RepeatWrapping);
  });

  it('draws the walker-composed tint AS-IS — TextureRect has no base colour of its own to fold in', async () => {
    const renderer = await renderIsolated(
      {},
      { x: 0, y: 0, w: 10, h: 10 },
      // The walker's own product: inherited(.5,.5,.5,.5) x self_modulate(1,.5,1,1).
      { tint: painterTint({ r: 0.5, g: 0.25, b: 0.5, a: 0.5 }) }
    );
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    const expected = new THREE.Color().setRGB(0.5, 0.25, 0.5, THREE.SRGBColorSpace);
    expect(material.color.r).toBeCloseTo(expected.r);
    expect(material.color.g).toBeCloseTo(expected.g);
    expect(material.color.b).toBeCloseTo(expected.b);
    expect(material.opacity).toBeCloseTo(0.5);
  });

  it('is transparent, double-sided and does not write depth (2D canvas-item convention)', async () => {
    const renderer = await renderIsolated({}, { x: 0, y: 0, w: 64, h: 32 });
    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    expect(material.side).toBe(THREE.DoubleSide);
  });
});

describe('<TextureRect> registered through <ControlCanvasWalker> (end-to-end walker plumbing)', () => {
  it('draws its quad through the real registry entry, at the walker-solved rect', async () => {
    controlComponentRegistry.register({ typeName: 'TextureRect', Component: TextureRect });
    controlSolverRegistry.clear();
    const fake = createFakeResourceLoader();
    fake.textures.seed(TEX, fakeTexture());

    const nodeWithRect: TscnNode = {
      ...textureRectNode(),
      properties: {
        ...textureRectNode().properties,
        anchorLeft: 0,
        anchorTop: 0,
        anchorRight: 0,
        anchorBottom: 0,
        offsetLeft: 0,
        offsetTop: 0,
        offsetRight: 300,
        offsetBottom: 100,
      },
    };
    const root = solveNode(nodeWithRect);

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
        >
          <ControlCanvasWalker
            tree={[root]}
            generation={0}
            viewport={VIEWPORT}
            theme={THEME}
            measurer={null}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );

    const meshes = renderer.scene.findAllByType('Mesh');
    expect(meshes).toHaveLength(1);
    const geometry = (meshes[0]!.instance as THREE.Mesh).geometry as THREE.PlaneGeometry;
    expect(geometry.parameters.width).toBe(300);
    expect(geometry.parameters.height).toBe(100);

    controlComponentRegistry.clear();
  });

  it('inherits texture_filter from the nearest ancestor that names one, past a PARENT_NODE ancestor in between', async () => {
    controlComponentRegistry.register({ typeName: 'TextureRect', Component: TextureRect });
    controlSolverRegistry.clear();
    const fake = createFakeResourceLoader();
    fake.textures.seed(TEX, fakeTexture());

    // This TextureRect names no texture_filter (PARENT_NODE, the parsed default).
    // The same leaf sits under three different ancestors.
    const leaf = textureRectNode();
    function ancestorSolveNode(
      path: string,
      type: string,
      properties: Record<string, unknown>,
      children: SolveNode[]
    ): SolveNode {
      const name = path.split('/').pop()!;
      const tscnNode: TscnNode = controlNode(name, type, { name, ...properties });
      return { ...emptySolveNode(), path, node: tscnNode, children };
    }
    function leafSolveNode(path: string): SolveNode {
      return { ...emptySolveNode(), path, node: leaf, children: [], resources: SCOPE };
    }
    const fullRect = { anchorLeft: 0, anchorTop: 0, anchorRight: 1, anchorBottom: 1 };

    // The grandparent names NearestFilter (1) and repeat enabled (2), and the parent
    // re-states PARENT_NODE (0) for both, so a walk that stops at the parent fails either.
    const parent = ancestorSolveNode(
      'Grandparent/Parent',
      'Control',
      { ...fullRect, textureFilter: 0, textureRepeat: 0 },
      [leafSolveNode('Grandparent/Parent/Leaf')]
    );
    const grandparent = ancestorSolveNode(
      'Grandparent',
      'Control',
      { ...fullRect, textureFilter: 1, textureRepeat: 2 },
      [parent]
    );

    const renderer = await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={[]}
          externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
        >
          <ControlCanvasWalker
            tree={[linkedTree(grandparent)]}
            generation={0}
            viewport={VIEWPORT}
            theme={THEME}
            measurer={null}
          />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );

    const material = (renderer.scene.findByType('Mesh').instance as THREE.Mesh)
      .material as THREE.MeshBasicMaterial;
    expect(material.map!.magFilter).toBe(THREE.NearestFilter);
    expect(material.map!.minFilter).toBe(THREE.NearestFilter);
    expect(material.map!.wrapS).toBe(THREE.RepeatWrapping);

    controlComponentRegistry.clear();
  });
});
