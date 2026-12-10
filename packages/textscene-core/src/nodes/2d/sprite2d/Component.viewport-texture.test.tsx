/**
 * A Sprite2D whose `texture` is a ViewportTexture samples the target's plain view, as any canvas
 * item samples a texture: it filters the stored bytes and multiplies them by its modulate in sRGB
 * (`renderer_canvas_render_rd.cpp:3318-3323`, `texture_storage.cpp:754`).
 */
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';

import { parseSprite2D } from './parser';
import { Sprite2D } from './Component';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { ViewportTextureProvider } from '../../../r3f/contexts/ViewportTextureContext';
import { ViewportTexturePublisher, viewportEntry } from '../../../r3f/testing/ViewportTexturePublisher';
import { createCanvasTarget } from '../../../r3f/offscreen/targets';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { canvasColorSpaceOf } from '../../../r3f/canvasColorSpace';
import { onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const VIEWPORT_TEXTURE_RESOURCE: TscnInternalResource = {
  id: 'ViewportTexture_1',
  type: 'ViewportTexture',
  data: { viewport_path: 'NodePath("SubViewport")' },
};

function spriteNode(properties: Record<string, string>): TscnNode {
  const heading = { type: 'node', attributes: { type: 'Sprite2D', name: 'ViewportSprite' } };
  return {
    rawProperties: {},
    name: 'ViewportSprite',
    type: 'Sprite2D',
    children: [],
    properties: parseSprite2D(heading, { texture: 'SubResource("ViewportTexture_1")', ...properties }),
  };
}

/** The texture the sprite's slot draws, given `published` from `Root/SubViewport`. */
async function drawnTexture(
  published: THREE.Texture,
  properties: Record<string, string> = {}
): Promise<THREE.Texture | null> {
  const fake = createFakeResourceLoader();
  await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={[VIEWPORT_TEXTURE_RESOURCE]} externalResources={[]}>
        <ViewportTextureProvider>
          <ViewportTexturePublisher
            path="Root/SubViewport"
            entry={viewportEntry(published, { x: 16, y: 16 })}
          />
          <NodePathProvider path="Root/ViewportSprite">
            <Sprite2D node={spriteNode(properties)} />
          </NodePathProvider>
        </ViewportTextureProvider>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  return onlySlot().texture;
}

describe('<Sprite2D> with a ViewportTexture', () => {
  /** Godot samples the target's RID with the item's sampler, so a matching reader needs no copy. */
  it("samples the target itself when it draws the whole target with the target's own sampler", async () => {
    const target = createCanvasTarget(16, 16, 'SubViewport', canvasColorSpaceOf(false));
    expect(await drawnTexture(target.texture)).toBe(target.texture);
    target.dispose();
  });

  it('draws a region of the target as the source rect of the whole target', async () => {
    const target = createCanvasTarget(16, 16, 'SubViewport', canvasColorSpaceOf(false));
    await drawnTexture(target.texture, { region_enabled: 'true', region_rect: 'Rect2(0, 0, 8, 16)' });
    const [command] = onlySlot().commands;
    expect(command?.kind === 'rect' && command.region.source).toEqual({ x: 0, y: 0, w: 8, h: 16 });
    target.dispose();
  });
});
