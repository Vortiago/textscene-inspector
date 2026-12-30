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
import { subResource } from '../../../testing/subResource';
import * as atlasBuild from '../../../resources/textures/atlastexture/build';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import { topDownTexture } from '../../../resources/textures/topDownTexture';
import * as shaderMaps from '../../../r3f/canvasShader/useCanvasShaderMaps';
import { loadWorkerJobs } from '../../../workers/loadWorkerJobs';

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
  it('keeps the whole normal and specular sheets when a generator arrives and clears', async () => {
    await loadWorkerJobs();
    const maps = vi.spyOn(shaderMaps, 'useCanvasShaderMaps');
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture');
    const view = (loaded: boolean) => {
      const resources = [
        subResource('FastNoiseLite', 'generator', { seed: '9' }),
        subResource('NoiseTexture2D', 'sheet', {
          width: '128',
          height: '64',
          ...(loaded && { noise: 'SubResource("generator")' }),
        }),
        subResource('AtlasTexture', 'atlas', {
          atlas: 'SubResource("sheet")',
          region: 'Rect2(1, 1, 2, 2)',
        }),
        subResource('CanvasTexture', 'canvas', {
          diffuse_texture: 'SubResource("sheet")',
          normal_texture: 'SubResource("atlas")',
          specular_texture: 'SubResource("atlas")',
        }),
      ];
      return (
        <SceneResourcesProvider externalResources={[]} internalResources={resources}>
          <Sprite2D node={node({ texture: 'SubResource("canvas")' })} />
        </SceneResourcesProvider>
      );
    };
    try {
      const renderer = await ReactThreeTestRenderer.create(view(false));
      for (const loaded of [false, true, false]) {
        await renderer.update(view(loaded));
        const { texture, commands } = onlySlot();
        expect(texture!.image).toMatchObject(loaded ? { width: 128, height: 64 } : { width: 4, height: 4 });
        expect(commands).toMatchObject([{ region: { source: { x: 0, y: 0, w: 128, h: 64 } } }]);
        const sheet = topDownTexture(texture!);
        const { maps: sampled } = maps.mock.results.at(-1)!.value;
        expect(sampled.normal).toBe(sheet);
        expect(sampled.specular).toBe(sheet);
        expect(crop).not.toHaveBeenCalled();
      }
      await renderer.unmount();
    } finally {
      maps.mockRestore();
      crop.mockRestore();
    }
  });

  it.each([false, true])(
    'samples the uncut placeholder in a canvas draw (custom shader %s)',
    async (shaded) => {
      const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
      const maps = vi.spyOn(shaderMaps, 'useCanvasShaderMaps');
      function scene(outerCanvas: boolean) {
        const sheet = 'SubResource("sheet")';
        const atlas = 'SubResource("atlas")';
        const canvas = 'SubResource("canvas")';
        const resources = [
          subResource('NoiseTexture2D', 'sheet', { width: '128', height: '64' }),
          subResource('AtlasTexture', 'atlas', {
            atlas: outerCanvas ? sheet : canvas,
            region: 'Rect2(2, 1, 4096, 2048)',
            filter_clip: 'true',
          }),
          subResource('CanvasTexture', 'canvas', {
            diffuse_texture: outerCanvas ? atlas : sheet,
            ...(outerCanvas && { normal_texture: atlas, specular_texture: atlas }),
            texture_filter: '1',
            texture_repeat: '2',
          }),
          subResource('Shader', 'code', {
            code: '"shader_type canvas_item; void fragment(){ COLOR = texture(TEXTURE, UV); }"',
          }),
          subResource('ShaderMaterial', 'material', { shader: 'SubResource("code")' }),
        ];
        const sprite = node({
          texture: outerCanvas ? canvas : atlas,
          ...(shaded && { material: 'SubResource("material")' }),
        });
        return (
          <SceneResourcesProvider externalResources={[]} internalResources={resources}>
            <Sprite2D node={sprite} />
          </SceneResourcesProvider>
        );
      }
      function check(outerCanvas: boolean) {
        expect(crop).not.toHaveBeenCalled();
        const { commands, texture, sampler } = onlySlot();
        expect(texture).toBe(texture2DPlaceholder());
        expect(sampler).toEqual({ filter: 1, repeat: 2 });
        const map = outerCanvas ? topDownTexture(texture2DPlaceholder()) : null;
        expect(maps).toHaveLastReturnedWith(
          expect.objectContaining({ maps: expect.objectContaining({ normal: map, specular: map }) })
        );
        expect(commands).toMatchObject([
          {
            kind: 'rect',
            region: {
              source: { x: outerCanvas ? 0 : 2, y: outerCanvas ? 0 : 1, w: 4096, h: 2048 },
              clipUv: !outerCanvas,
            },
          },
        ]);
      }
      try {
        const renderer = await ReactThreeTestRenderer.create(scene(false));
        check(false);
        await renderer.update(scene(true));
        check(true);
        await renderer.unmount();
      } finally {
        maps.mockRestore();
        crop.mockRestore();
      }
    }
  );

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
