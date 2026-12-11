import type { ReactElement } from 'react';
import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseSprite2D } from './parser';
import { Sprite2D } from './Component';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnNode } from '../../../parser/types';
import { mountedSlots, onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const heading = { type: 'node', attributes: { type: 'Sprite2D', name: 'S' } };
const TEX = 'res://sprite.png';

function node(raw: Record<string, string> = {}, children: TscnNode[] = []): TscnNode {
  return {
    rawProperties: {},
    name: 'S',
    type: 'Sprite2D',
    children,
    properties: parseSprite2D(heading, { texture: 'ExtResource("1")', ...raw }),
  };
}

async function render(rootNode: TscnNode) {
  const fake = createFakeResourceLoader();
  const tex = new THREE.Texture();
  (tex as unknown as { image: { width: number; height: number } }).image = { width: 100, height: 50 };
  fake.textures.seed(TEX, tex);
  // Direct dispatcher-free render: children nodes become nested <Sprite2D>.
  const renderNode = (n: TscnNode): ReactElement => (
    <Sprite2D node={n}>
      {n.children.map((c, i) => (
        <Sprite2D key={i} node={c} />
      ))}
    </Sprite2D>
  );
  return ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={[]}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
      >
        {renderNode(rootNode)}
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
}

describe('Sprite2D parser parity', () => {
  it('self_modulate defaults to white opaque', () => {
    expect(parseSprite2D(heading, {}).self_modulate).toEqual({ r: 1, g: 1, b: 1, a: 1 });
  });
  it('parses self_modulate Color', () => {
    expect(parseSprite2D(heading, { self_modulate: 'Color(0.5, 0.25, 0, 1)' }).self_modulate).toEqual({
      r: 0.5,
      g: 0.25,
      b: 0,
      a: 1,
    });
  });
});

describe('Sprite2D render parity', () => {
  it('hands the modulate to the slot in sRGB, which the shader converts', async () => {
    await render(node({ modulate: 'Color(0.5, 0.5, 0.5, 1)' }));
    expect(onlySlot().finalModulate).toEqual({ r: 0.5, g: 0.5, b: 0.5, a: 1 });
  });

  it('self_modulate multiplies onto own pixels', async () => {
    await render(node({ self_modulate: 'Color(0, 0, 0, 1)' }));
    expect(onlySlot().finalModulate).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });

  it('self_modulate does NOT propagate to child CanvasItems', async () => {
    const child = node(); // default white modulate/self_modulate
    await render(node({ self_modulate: 'Color(0, 0, 0, 1)' }, [child]));
    const [parent, drawnChild] = mountedSlots();
    expect(parent!.finalModulate.r).toBe(0); // parent's own pixels darkened
    expect(drawnChild!.finalModulate.r).toBe(1); // child unaffected by parent self_modulate
  });

  it('region_rect + hframes subdivide the region (not the full image)', async () => {
    // image 100×50, region (0,0,40,20), hframes=2 → frame width = 40/2 = 20.
    await render(node({ region_enabled: 'true', region_rect: 'Rect2(0, 0, 40, 20)', hframes: '2' }));
    const [command] = onlySlot().commands;
    expect(command?.kind === 'rect' && command.region.source).toEqual({ x: 0, y: 0, w: 20, h: 20 });
  });
});
