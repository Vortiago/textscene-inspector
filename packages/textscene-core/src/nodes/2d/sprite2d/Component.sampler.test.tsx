/**
 * Tests that a Sprite2D samples its texture with the effective `texture_filter` and
 * `texture_repeat` of the CanvasItem tree (`scene/main/canvas_item.cpp:1625-1699`), and that the
 * root of the tree takes the project's canvas texture defaults (`editor/editor_node.cpp:451-460`).
 */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { CanvasItemTextureFilter, CanvasItemTextureRepeat } from '../../../godot/scene/canvasItem';
import { onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseSprite2D } from './parser';
import { Sprite2D } from './Component';
import { Node2D } from '../../base/node2d/Component';
import { parseNode2D } from '../../base/node2d/parser';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnNode } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const projectSettingsMock = vi.hoisted(() => ({ settings: null as Record<string, string> | null }));

vi.mock('../../../r3f/contexts/ProjectSettingsContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../r3f/contexts/ProjectSettingsContext')>()),
  useProjectSettings: () => projectSettingsMock,
}));

beforeEach(() => {
  projectSettingsMock.settings = null;
});

const TEX = 'res://sprite.png';

// CanvasItem enums (`canvas_item.h:52-69`), as a `.tscn` stores them.
const NEAREST = String(CanvasItemTextureFilter.NEAREST);
const LINEAR = String(CanvasItemTextureFilter.LINEAR);
const LINEAR_WITH_MIPMAPS = String(CanvasItemTextureFilter.LINEAR_WITH_MIPMAPS);
const REPEAT_ENABLED = String(CanvasItemTextureRepeat.ENABLED);

function sprite(raw: Record<string, string> = {}): TscnNode {
  const heading = { type: 'node', attributes: { type: 'Sprite2D', name: 'S' } };
  return {
    rawProperties: {},
    name: 'S',
    type: 'Sprite2D',
    children: [],
    properties: parseSprite2D(heading, { texture: 'ExtResource("1")', ...raw }),
  };
}

function node2d(raw: Record<string, string>): TscnNode {
  const heading = { type: 'node', attributes: { type: 'Node2D', name: 'P' } };
  return {
    rawProperties: {},
    name: 'P',
    type: 'Node2D',
    children: [],
    properties: parseNode2D(heading, raw),
  };
}

/** A texture as the loader hands it over: imported with mipmaps. */
function mipmappedImage(): THREE.Texture {
  const texture = new THREE.Texture();
  (texture as unknown as { image: { width: number; height: number } }).image = { width: 8, height: 8 };
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  return texture;
}

/** Renders `leaf`, inside `parent` when given, and returns the sampler its slot draws with. */
async function drawnSampler(leaf: TscnNode, parent?: TscnNode) {
  const fake = createFakeResourceLoader();
  fake.textures.seed(TEX, mipmappedImage());
  const tree = parent ? (
    <Node2D node={parent}>
      <Sprite2D node={leaf} />
    </Node2D>
  ) : (
    <Sprite2D node={leaf} />
  );
  await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[]}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
      >
        {tree}
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  return onlySlot().sampler;
}

describe('Sprite2D texture sampler', () => {
  it('samples nearest under a Node2D parent that sets Nearest', async () => {
    const sampler = await drawnSampler(sprite(), node2d({ texture_filter: NEAREST }));
    expect(sampler.filter).toBe(CanvasItemTextureFilter.NEAREST);
  });

  it('samples linear by default', async () => {
    // The viewport default is Linear, whose sampler sets `max_lod = 0` (`material_storage.cpp:2472-2476`).
    expect((await drawnSampler(sprite())).filter).toBe(CanvasItemTextureFilter.LINEAR);
  });

  it('lets its own filter beat the parent', async () => {
    const sampler = await drawnSampler(
      sprite({ texture_filter: LINEAR }),
      node2d({ texture_filter: NEAREST })
    );
    expect(sampler.filter).toBe(CanvasItemTextureFilter.LINEAR);
  });

  it('reads the mip chain under Linear Mipmaps', async () => {
    const sampler = await drawnSampler(sprite({ texture_filter: LINEAR_WITH_MIPMAPS }));
    expect(sampler.filter).toBe(CanvasItemTextureFilter.LINEAR_WITH_MIPMAPS);
  });

  it('samples nearest when the project setting default_texture_filter is Nearest, with nothing set on the nodes', async () => {
    projectSettingsMock.settings = { 'rendering/textures/canvas_textures/default_texture_filter': '0' };
    expect((await drawnSampler(sprite())).filter).toBe(CanvasItemTextureFilter.NEAREST);
  });

  it('repeats when texture_repeat is Enabled on a parent', async () => {
    const sampler = await drawnSampler(sprite(), node2d({ texture_repeat: REPEAT_ENABLED }));
    expect(sampler.repeat).toBe(CanvasItemTextureRepeat.ENABLED);
  });

  it('clamps by default', async () => {
    expect((await drawnSampler(sprite())).repeat).toBe(CanvasItemTextureRepeat.DISABLED);
  });
});
