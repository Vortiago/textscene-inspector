/**
 * <Line2D> with a `texture`: the strip carries Godot's UVs, the material samples the texture, and
 * the item's `texture_repeat` decides the wrap. The texture is 64 by 32, so `tile_aspect` is 2.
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
import { CanvasItemTextureRepeat } from '../../../godot/scene/canvasItem';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { Line2D } from './Component';
import { parseLine2D } from './parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import type { ParsedHeading } from '../../../parser/utils';
import type { TscnNode } from '../../../parser/types';
import {
  UNSET_VIEWPORT_TEXTURE,
  UNSET_VIEWPORT_TEXTURE_REF,
} from '../../../resources/textures/viewporttexture/unsetViewportTexture.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TEXTURE_PATH = 'res://stripes.png';
const TEXTURE_WIDTH = 64;
const TEXTURE_HEIGHT = 32;
const TILE = '1';
const STRETCH = '2';

function lineNode(rawProps: Record<string, string>): TscnNode {
  const heading: ParsedHeading = { type: 'node', attributes: { name: 'Line', type: 'Line2D' } };
  return {
    rawProperties: {},
    name: 'Line',
    type: 'Line2D',
    children: [],
    properties: parseLine2D(heading, {
      points: 'PackedVector2Array(0, 0, 128, 0)',
      width: '16.0',
      texture: 'ExtResource("1")',
      ...rawProps,
    }),
  };
}

async function render(rawProps: Record<string, string>, { loaded = true } = {}) {
  const fake = createFakeResourceLoader();
  const texture = new THREE.Texture();
  Object.assign(texture, { image: { width: TEXTURE_WIDTH, height: TEXTURE_HEIGHT } });
  if (loaded) fake.textures.seed(TEXTURE_PATH, texture);
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[]}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEXTURE_PATH }]}
      >
        <Line2D node={lineNode(rawProps)} />
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return { renderer, fake, texture };
}

/** The vertex arrays of the stroke the line asks its canvas shader slot to draw. */
function strokeArrays() {
  const [command] = onlySlot().commands;
  if (command?.kind !== 'mesh') throw new Error(`expected a mesh command, got ${command?.kind}`);
  return command.arrays;
}

/** The `u` of the last vertex, which sits at the end of the line. */
const endU = () => strokeArrays().uvs.at(-1)!.x;

describe('<Line2D> texture', () => {
  it('hands the texture to the slot', async () => {
    const { texture } = await render({});
    expect(onlySlot().texture?.source).toBe(texture.source);
  });

  it('draws without a texture for a line with no texture', async () => {
    await render({ texture: 'null' });
    expect(onlySlot().texture).toBeNull();
  });

  it('puts every vertex on the top-left texel for texture_mode NONE', async () => {
    await render({});
    for (const uv of strokeArrays().uvs) expect([uv.x, uv.y]).toEqual([0, 0]);
  });

  it('runs u over width times the texture’s aspect for TILE', async () => {
    await render({ texture_mode: TILE });
    // 128 / (16 * 2) = 4 tiles.
    expect(endU()).toBe(4);
    const { uvs } = strokeArrays();
    expect([uvs[0]!.y, uvs[1]!.y]).toEqual([0, 1]);
  });

  it('runs u from 0 to 1 for STRETCH', async () => {
    await render({ texture_mode: STRETCH });
    expect(endU()).toBe(1);
  });

  it('draws the strip once the texture arrives, with its aspect', async () => {
    const rendered = await render({ texture_mode: TILE }, { loaded: false });
    expect(mountedSlots()).toHaveLength(0);

    await ReactThreeTestRenderer.act(async () => {
      rendered.fake.textures._resolve(TEXTURE_PATH, rendered.texture);
    });
    await settleLoads();
    expect(endU()).toBe(4);
  });

  it('clamps past the first tile at the default texture_repeat', async () => {
    await render({ texture_mode: TILE });
    expect(onlySlot().sampler.repeat).toBe(CanvasItemTextureRepeat.DISABLED);
  });

  it('repeats where texture_repeat is Enabled', async () => {
    await render({ texture_mode: TILE, texture_repeat: '2' });
    expect(onlySlot().sampler.repeat).toBe(CanvasItemTextureRepeat.ENABLED);
  });

  it('multiplies the texture by default_color', async () => {
    await render({ default_color: 'Color(1, 0, 0, 1)' });
    expect(onlySlot().texture).not.toBeNull();
    expect(strokeArrays().colors).toEqual([{ r: 1, g: 0, b: 0, a: 1 }]);
  });

  it('takes Godot’s NaN aspect from a texture that reports size 0, so TILE reads u as NaN', async () => {
    // 0 / 0 is NaN, which `tile_aspect <= 0` lets through (`line_builder.cpp:55`) and which
    // Godot's `Size2::aspect` gives for a ViewportTexture that was never set up.
    await ReactThreeTestRenderer.create(
      <ResourceLoaderProvider loader={createFakeResourceLoader().loader}>
        <SceneResourcesProvider internalResources={[UNSET_VIEWPORT_TEXTURE]} externalResources={[]}>
          <Line2D node={lineNode({ texture: UNSET_VIEWPORT_TEXTURE_REF, texture_mode: TILE })} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    );
    await settleLoads();
    expect(endU()).toBeNaN();
  });
});

describe('Line2D with a CanvasTexture', () => {
  it('hands the slot the CanvasTexture its texture names', async () => {
    const line = parsedNode(
      { type: 'Line2D', name: 'L' },
      { texture: CANVAS_TEXTURE_REF, points: 'PackedVector2Array(0, 0, 0, 32)', width: '8.0' }
    );
    await renderOnLitCanvas(<Line2D node={line} />, [canvasTexture({ normal_texture: FLAT_GREY_REF })]);
    await settleSlots();
    expect(onlySlot().canvasTexture?.slot.normalTexture).toBeDefined();
  });
});
