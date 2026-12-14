import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { loadSimulate } from './simulateModule';
import * as THREE from 'three';
import {
  UNSET_VIEWPORT_TEXTURE,
  UNSET_VIEWPORT_TEXTURE_REF,
} from '../../../resources/textures/viewporttexture/unsetViewportTexture.testkit';
import ReactThreeTestRenderer from '@react-three/test-renderer';

import { parseCPUParticles2D } from './parser';
import { CPUParticles2D } from './Component';
import { CanvasWorkspaceProvider } from '../../../r3f/contexts/CanvasWorkspaceContext';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import type { TscnNode, TscnInternalResource } from '../../../parser/types';
import { subResource } from '../../../testing/subResource';
import { mountedSlots, onlySlot } from '../../../r3f/canvasShader/slotProps.testkit';
import { CanvasItemTextureFilter } from '../../../godot/scene/canvasItem';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TEX = 'res://ball.png';
const NORMAL_MAP = 'res://ball_normal.png';
const nodeHeading = { type: 'node' as const, attributes: { type: 'CPUParticles2D', name: 'Fx' } };

/** Pinned so every pose below is a pure function of the fixture text. */
const DETERMINISTIC = {
  use_fixed_seed: 'true',
  seed: '4242',
  fixed_fps: '30',
  preprocess: '0.95',
};

function node(raw: Record<string, string> = {}, children: TscnNode[] = []): TscnNode {
  return {
    rawProperties: {},
    name: 'Fx',
    type: 'CPUParticles2D',
    children,
    properties: parseCPUParticles2D(nodeHeading, {
      texture: 'ExtResource("1")',
      amount: '8',
      ...DETERMINISTIC,
      ...raw,
    }),
  };
}

async function render(
  rootNode: TscnNode,
  options: {
    seedTexture?: boolean;
    texture?: THREE.Texture;
    internalResources?: TscnInternalResource[];
    fake?: ReturnType<typeof createFakeResourceLoader>;
  } = {}
) {
  const fake = options.fake ?? createFakeResourceLoader();
  if (options.texture) {
    fake.textures.seed(TEX, options.texture);
  } else if (options.seedTexture !== false) {
    const texture = new THREE.Texture();
    (texture as unknown as { image: { width: number; height: number } }).image = {
      width: 8,
      height: 8,
    };
    fake.textures.seed(TEX, texture);
  } else {
    fake.textures.seed(TEX, null);
  }

  return ReactThreeTestRenderer.create(
    <CanvasWorkspaceProvider workspace="2d">
      <ResourceLoaderProvider loader={fake.loader}>
        <SceneResourcesProvider
          internalResources={options.internalResources ?? []}
          externalResources={[
            { id: '1', type: 'Texture2D', path: TEX },
            { id: '2', type: 'Texture2D', path: NORMAL_MAP },
          ]}
        >
          <CPUParticles2D node={rootNode} />
        </SceneResourcesProvider>
      </ResourceLoaderProvider>
    </CanvasWorkspaceProvider>
  );
}

/** The width and height of the one quad the emitter draws an instance of each particle with. */
function quadSize(): [number, number] {
  const [command] = onlySlot().commands;
  if (command?.kind !== 'multimesh') throw new Error(`expected a multimesh command, got ${command?.kind}`);
  const xs = command.arrays.points.map(({ x }) => x);
  const ys = command.arrays.points.map(({ y }) => y);
  return [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

// The component loads this chunk lazily, so it lands before the first render.
beforeAll(loadSimulate);

describe('<CPUParticles2D>', () => {
  it('sizes the quad to the texture, so one texture pixel is one world unit', async () => {
    await render(node({ amount: '1', explosiveness: '1', gravity: 'Vector2(0, 0)' }));
    // An 8x8 texture at the default scale_amount of 1.
    expect(quadSize()).toEqual([8, 8]);
  });

  /** An unset ViewportTexture reports size 0 (`viewport.cpp:156-160`), and Godot 4.6.3 draws nothing. */
  it('gives the quad no area for a texture that reports size 0', async () => {
    await render(
      node({
        amount: '1',
        explosiveness: '1',
        gravity: 'Vector2(0, 0)',
        texture: UNSET_VIEWPORT_TEXTURE_REF,
      }),
      { internalResources: [UNSET_VIEWPORT_TEXTURE] }
    );
    expect(quadSize()).toEqual([0, 0]);
  });

  it('skips an emitting node and its texture while particles are off', async () => {
    const fake = createFakeResourceLoader();
    const view = (particles: boolean) => (
      <ViewShowProvider quality={{ particles }}>
        <CanvasWorkspaceProvider workspace="2d">
          <ResourceLoaderProvider loader={fake.loader}>
            <SceneResourcesProvider
              internalResources={[]}
              externalResources={[{ id: '1', type: 'Texture2D', path: TEX }]}
            >
              <CPUParticles2D node={node()} />
            </SceneResourcesProvider>
          </ResourceLoaderProvider>
        </CanvasWorkspaceProvider>
      </ViewShowProvider>
    );
    fake.textures.seed(TEX, new THREE.DataTexture(new Uint8Array(4), 1, 1));
    const renderer = await ReactThreeTestRenderer.create(view(false));
    expect(mountedSlots()).toHaveLength(0);
    expect(fake.textures.pinCounts.get(TEX) ?? 0).toBe(0);
    await renderer.update(view(true));
    expect(mountedSlots()).toHaveLength(1);
    expect(fake.textures.pinCounts.get(TEX)).toBeGreaterThan(0);
  });

  it('draws nothing when `emitting = false` (error path for the six dormant emitters)', async () => {
    await render(node({ emitting: 'false' }));
    expect(mountedSlots()).toHaveLength(0);
  });

  describe('with a normal-mapped CanvasTexture', () => {
    const wrapper = subResource('CanvasTexture', 'CanvasTexture_1', {
      diffuse_texture: 'ExtResource("1")',
      normal_texture: 'ExtResource("2")',
    });

    async function normalMapPins(emitting: string) {
      const fake = createFakeResourceLoader();
      fake.textures.seed(NORMAL_MAP, new THREE.Texture());
      await render(node({ emitting, texture: 'SubResource("CanvasTexture_1")' }), {
        fake,
        internalResources: [wrapper],
      });
      return fake.textures.pinCounts.get(NORMAL_MAP) ?? 0;
    }

    it('loads the normal map while it emits', async () => {
      expect(await normalMapPins('true')).toBeGreaterThan(0);
    });

    it('loads no normal map while it is not emitting', async () => {
      expect(await normalMapPins('false')).toBe(0);
    });
  });

  it('still positions its children when it is not emitting', async () => {
    const child: TscnNode = {
      rawProperties: {},
      name: 'Marker',
      type: 'Node2D',
      children: [],
      properties: {},
    };
    const renderer = await render(node({ emitting: 'false' }, [child]));
    // The child is passed through CanvasItem2D's children slot, not the body.
    expect(mountedSlots()).toHaveLength(0);
    expect(renderer.scene.findAllByType('Group').length).toBeGreaterThan(0);
  });

  // Godot's loader leaves the texture null, and the multimesh draws with white (`cpu_particles_2d.cpp:1288-1291`).
  it('draws white 1 by 1 particles for a texture that failed', async () => {
    await render(node({ amount: '32' }), { seedTexture: false });
    expect(onlySlot().texture).toBeNull();
    expect(quadSize()).toEqual([1, 1]);
  });

  it('hands the CanvasItem modulate to the slot', async () => {
    await render(node({ modulate: 'Color(1, 0, 0, 0.5)' }));
    expect(onlySlot().finalModulate).toEqual({ r: 1, g: 0, b: 0, a: 0.5 });
  });

  /** The placement the emitter gives its multimesh, inside the item it draws at. */
  async function placementOf(raw: Record<string, string>) {
    await render(
      node({ scale: 'Vector2(3, 3)', amount: '1', explosiveness: '1', gravity: 'Vector2(0, 0)', ...raw })
    );
    const [command] = onlySlot().commands;
    return command?.kind === 'multimesh' ? command.transform : undefined;
  }

  it('cancels the node’s own scale under Godot’s default global coords', async () => {
    // `local_coords = false` draws at the canvas transform, so the placement inverts the item's scale.
    expect((await placementOf({ local_coords: 'false' }))?.a).toBeCloseTo(1 / 3, 6);
  });

  it('lets the node’s scale reach the quads under `local_coords`', async () => {
    expect((await placementOf({ local_coords: 'true' }))?.a ?? 1).toBeCloseTo(1, 6);
  });
});

describe('CPUParticles2D texture sampler', () => {
  it('samples the texture nearest where texture_filter is Nearest', async () => {
    await render(node({ texture_filter: '1' }));
    expect(onlySlot().sampler.filter).toBe(CanvasItemTextureFilter.NEAREST);
  });
});
