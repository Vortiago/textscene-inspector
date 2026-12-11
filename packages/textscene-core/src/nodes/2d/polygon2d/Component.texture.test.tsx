/**
 * Tests Polygon2D's textured fill. Godot's per-vertex UV (`scene/2d/polygon_2d.cpp`)
 * expands to `tex_scale ⊙ (rot(v) + tex_ofs) / tex_size`, the scale applying to
 * the offset too. UVs are per vertex, so these pin the `uv` buffer against the
 * vertex buffer, not just its presence.
 */
import { describe, expect, it, vi } from 'vitest';
import './index';
import { parsedNode } from '../../../parser/testing/parserKit';
import {
  canvasTexture,
  CANVAS_TEXTURE_REF,
  FLAT_GREY_REF,
  renderOnLitCanvas,
} from '../../../r3f/testing/canvasTextureLighting';
import { mountedSlots, onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import { CanvasItemTextureFilter, CanvasItemTextureRepeat } from '../../../godot/scene/canvasItem';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Polygon2D } from './Component';
import { parsePolygon2D } from './parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import {
  createFakeResourceLoader,
  type FakeResourceLoader,
} from '../../../resources/testing/createFakeResourceLoader';
import type { ParsedHeading } from '../../../parser/utils';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import {
  UNSET_VIEWPORT_TEXTURE,
  UNSET_VIEWPORT_TEXTURE_REF,
} from '../../../resources/textures/viewporttexture/unsetViewportTexture.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TEX = 'res://shadow_gradient.png';
/** Deliberately non-square, so an x/y swap in the divide cannot pass. */
const TEX_W = 256;
const TEX_H = 128;

function node(rawProps: Record<string, string>): TscnNode {
  const heading: ParsedHeading = { type: 'node', attributes: { name: 'Poly', type: 'Polygon2D' } };
  return {
    rawProperties: {},
    name: 'Poly',
    type: 'Polygon2D',
    children: [],
    properties: parsePolygon2D(heading, rawProps),
  };
}

function loadedTexture(): THREE.Texture {
  const tex = new THREE.Texture();
  // Seeded with Repeat on purpose. A file-loaded entry is clamp, but a producer
  // can hand over Repeat, so `useCanvas2DTexture` forces clamp. Seeding the
  // opposite wrapping proves the clamp below is forced, not inherited.
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  (tex as unknown as { image: { width: number; height: number } }).image = {
    width: TEX_W,
    height: TEX_H,
  };
  return tex;
}

async function mount(
  rawProps: Record<string, string>,
  fake: FakeResourceLoader,
  internalResources: readonly TscnInternalResource[] = []
) {
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={internalResources}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
      >
        <Polygon2D node={node(rawProps)} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

async function render(rawProps: Record<string, string>) {
  const fake = createFakeResourceLoader();
  const tex = loadedTexture();
  fake.textures.seed(TEX, tex);
  const renderer = await mount(rawProps, fake);
  await settleLoads();
  return { renderer, tex };
}

/** The vertex arrays the polygon asks its canvas shader slot to draw. */
function drawnArrays() {
  const [command] = onlySlot().commands;
  if (command?.kind !== 'mesh') throw new Error(`expected a mesh command, got ${command?.kind}`);
  return command.arrays;
}

const uvPairs = () => drawnArrays().uvs.map(({ x, y }) => [x, y]);

const SQUARE = 'PackedVector2Array(0, 0, 64, 0, 64, 64, 0, 64)';

describe('<Polygon2D> textured fill', () => {
  it('hands the resolved texture to the slot', async () => {
    const { tex } = await render({ polygon: SQUARE, texture: 'ExtResource("1")' });
    // Not `toBe(tex)`: the canvas gets a `NoColorSpace` clone (`canvas2DTextureDecode.ts`), as in Godot.
    expect(onlySlot().texture?.source).toBe(tex.source);
  });

  it('maps each `uv` texel to its own vertex, divided by the texture size', async () => {
    await render({
      polygon: SQUARE,
      texture: 'ExtResource("1")',
      // One UV per polygon vertex, in texel space as Godot stores them.
      uv: 'PackedVector2Array(0, 0, 256, 0, 256, 128, 0, 128)',
    });
    // Vertex identity must survive triangulation: four points in, four UVs out, in the authored order.
    expect(drawnArrays().points).toHaveLength(4);
    expect(uvPairs()).toEqual([
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
  });

  /**
   * Godot divides by the size 0 an unset ViewportTexture reports (`polygon_2d.cpp:224-237`), and
   * Godot 4.6.3 fills the polygon with the placeholder's top-left texel.
   */
  it('maps every vertex to the top-left texel of a texture that reports size 0', async () => {
    await mount({ polygon: SQUARE, texture: UNSET_VIEWPORT_TEXTURE_REF }, createFakeResourceLoader(), [
      UNSET_VIEWPORT_TEXTURE,
    ]);
    await settleLoads();
    expect(uvPairs()).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
  });

  it('falls back to the offset polygon coordinates when `uv` does not match the vertex count', async () => {
    await render({
      polygon: SQUARE,
      texture: 'ExtResource("1")',
      offset: 'Vector2(32, 16)',
      uv: 'PackedVector2Array(0, 0)', // wrong length → Godot ignores it
    });
    const got = uvPairs();
    // points[i] = polygon[i] + offset, then / tex_size.
    expect(got[0]![0]).toBeCloseTo(32 / TEX_W, 6);
    expect(got[0]![1]).toBeCloseTo(16 / TEX_H, 6);
    expect(got[2]![0]).toBeCloseTo((64 + 32) / TEX_W, 6);
    expect(got[2]![1]).toBeCloseTo((64 + 16) / TEX_H, 6);
  });

  it('composes texture_scale over texture_offset — the scale multiplies the offset too', async () => {
    await render({
      polygon: SQUARE,
      texture: 'ExtResource("1")',
      uv: 'PackedVector2Array(0, 0, 64, 0, 64, 64, 0, 64)',
      texture_offset: 'Vector2(10, 20)',
      texture_scale: 'Vector2(2, 3)',
    });
    const got = uvPairs();
    // uv' = scale ⊙ (v + offset) / tex_size, for rot = 0.
    expect(got[0]![0]).toBeCloseTo((2 * (0 + 10)) / TEX_W, 6);
    expect(got[0]![1]).toBeCloseTo((3 * (0 + 20)) / TEX_H, 6);
    expect(got[1]![0]).toBeCloseTo((2 * (64 + 10)) / TEX_W, 6);
    expect(got[1]![1]).toBeCloseTo((3 * (0 + 20)) / TEX_H, 6);
  });

  it('rotates the UV before offsetting and scaling', async () => {
    await render({
      polygon: SQUARE,
      texture: 'ExtResource("1")',
      uv: 'PackedVector2Array(0, 0, 64, 0, 64, 64, 0, 64)',
      texture_rotation: String(Math.PI / 2),
    });
    const got = uvPairs();
    // rot(64, 0) by +90° = (cos*64 - sin*0, sin*64 + cos*0) = (0, 64).
    expect(got[1]![0]).toBeCloseTo(0 / TEX_W, 5);
    expect(got[1]![1]).toBeCloseTo(64 / TEX_H, 5);
  });

  it('clamps rather than repeats — Godot canvas items default to texture_repeat disabled', async () => {
    await render({ polygon: SQUARE, texture: 'ExtResource("1")' });
    expect(onlySlot().sampler.repeat).toBe(CanvasItemTextureRepeat.DISABLED);
  });

  it('repeats the texture where texture_repeat is Enabled, for UVs that leave 0 to 1', async () => {
    await render({ polygon: SQUARE, texture: 'ExtResource("1")', texture_repeat: '2' });
    expect(onlySlot().sampler.repeat).toBe(CanvasItemTextureRepeat.ENABLED);
  });

  it('samples nearest where texture_filter is Nearest', async () => {
    await render({ polygon: SQUARE, texture: 'ExtResource("1")', texture_filter: '1' });
    expect(onlySlot().sampler.filter).toBe(CanvasItemTextureFilter.NEAREST);
  });

  it('draws the textured fill once the texture arrives', async () => {
    const fake = createFakeResourceLoader();
    await mount({ polygon: SQUARE, texture: 'ExtResource("1")' }, fake);
    expect(mountedSlots()).toHaveLength(0);

    await ReactThreeTestRenderer.act(async () => {
      fake.textures._resolve(TEX, loadedTexture());
    });

    expect(onlySlot().texture).not.toBeNull();
  });

  it('leaves the fill untextured when there is no texture', async () => {
    await render({ polygon: SQUARE });
    expect(onlySlot().texture).toBeNull();
  });
});

describe('<Polygon2D> vertex_colors', () => {
  it('writes one color per vertex when the count matches', async () => {
    await render({
      polygon: SQUARE,
      vertex_colors: 'PackedColorArray(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1)',
    });
    const { colors } = drawnArrays();
    expect(colors).toHaveLength(4);
    expect(colors[0]).toEqual({ r: 1, g: 0, b: 0, a: 1 });
  });

  it('keeps each vertex colour as stored, sRGB, for the draw to interpolate and multiply in sRGB', async () => {
    await render({
      polygon: SQUARE,
      vertex_colors: 'PackedColorArray(0.6, 0.6, 0.6, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1)',
    });
    expect(drawnArrays().colors[0]!.r).toBeCloseTo(0.6, 2);
  });

  it('ignores a vertex_colors array whose length does not match the vertices', async () => {
    await render({ polygon: SQUARE, vertex_colors: 'PackedColorArray(1, 0, 0, 1)' });
    expect(drawnArrays().colors).toHaveLength(1);
  });

  it("does not fold the node's own color.a into the colours once vertex_colors replaces color", async () => {
    // `polygon_2d.cpp:310-314` assigns the vertex Color outright when the sizes
    // match, so `color`, alpha included, never enters the mesh, and
    // `canvas_item_add_mesh` gets a bare `Color(1, 1, 1)` (`polygon_2d.cpp:401`).
    await render({
      polygon: SQUARE,
      color: 'Color(1, 1, 1, 0.2)',
      vertex_colors: 'PackedColorArray(1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 1, 1, 1, 1)',
    });
    expect(drawnArrays().colors.map(({ a }) => a)).toEqual([1, 1, 1, 1]);
  });
});

describe('Polygon2D with a CanvasTexture', () => {
  it('hands the slot the CanvasTexture its texture names', async () => {
    const polygon = parsedNode(
      { type: 'Polygon2D', name: 'P' },
      { texture: CANVAS_TEXTURE_REF, polygon: 'PackedVector2Array(-4, -4, 4, -4, 4, 4, -4, 4)' }
    );
    await renderOnLitCanvas(<Polygon2D node={polygon} />, [canvasTexture({ normal_texture: FLAT_GREY_REF })]);
    await settleSlots();
    expect(onlySlot().canvasTexture?.slot.normalTexture).toBeDefined();
  });
});
