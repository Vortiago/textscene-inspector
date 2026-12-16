/** Tests that TouchScreenButton draws `texture_normal` with its top-left corner at the node origin. */
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { mountedSlots, onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseTouchScreenButton } from './parser';
import { TouchScreenButton } from './Component';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ViewShowProvider } from '../../../r3f/viewShow/ViewShowContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import type { CanvasShaderCommand } from '../../../r3f/canvasShader/canvasCommands';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { subResource } from '../../../testing/subResource';
import * as atlasBuild from '../../../resources/textures/atlastexture/build';
import { texture2DPlaceholder } from '../../../resources/textures/texture2DPlaceholder';
import { heading } from '../../../parser/testing/parserKit';
import { RunningGameScope } from '../../../r3f/contexts/EditorHintContext';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TEXTURE_PATH = 'res://button.png';
const buttonHeading = heading('TouchScreenButton', { name: 'Jump' });
const circleShape: TscnInternalResource = {
  id: 'CircleShape2D_1',
  type: 'CircleShape2D',
  data: { radius: '15' },
};
const marginedAtlas: TscnInternalResource = {
  id: 'AtlasTexture_1',
  type: 'AtlasTexture',
  data: { atlas: 'ExtResource("1")', region: 'Rect2(0, 0, 32, 16)', margin: 'Rect2(0, 0, 8, 4)' },
};

function buttonNode(raw: Record<string, string>): TscnNode {
  return {
    rawProperties: {},
    name: 'Jump',
    type: 'TouchScreenButton',
    children: [],
    properties: parseTouchScreenButton(buttonHeading, raw),
  };
}

function scene(
  node: TscnNode,
  {
    showCollisions = false,
    children = null as ReactElement | null,
    isRunningGame = false,
    resources = [] as TscnInternalResource[],
  } = {}
) {
  const fake = createFakeResourceLoader();
  const texture = new THREE.DataTexture(new Uint8Array(64 * 32 * 4), 64, 32);
  fake.textures.seed(TEXTURE_PATH, texture);
  return (
    <ResourceLoaderProvider loader={fake.loader}>
      <ViewShowProvider show={{ collisions: showCollisions }}>
        <SceneResourcesProvider
          internalResources={[circleShape, marginedAtlas, ...resources]}
          externalResources={[{ id: '1', type: 'Texture2D', path: TEXTURE_PATH }]}
        >
          {isRunningGame ? (
            <RunningGameScope>
              <TouchScreenButton node={node}>{children}</TouchScreenButton>
            </RunningGameScope>
          ) : (
            <TouchScreenButton node={node}>{children}</TouchScreenButton>
          )}
        </SceneResourcesProvider>
      </ViewShowProvider>
    </ResourceLoaderProvider>
  );
}

async function render(node: TscnNode, options?: Parameters<typeof scene>[1]) {
  const renderer = await ReactThreeTestRenderer.create(scene(node, options));
  await settleSlots();
  return renderer;
}

const TEXTURED = { texture_normal: 'ExtResource("1")' };
const SHAPED = { ...TEXTURED, shape: 'SubResource("CircleShape2D_1")' };

type Command = CanvasShaderCommand;

const drawnCommands = (): Command[] => mountedSlots().flatMap((slot) => [...slot.commands]);
const rects = () => drawnCommands().filter((command) => command.kind === 'rect');
const outlines = () => drawnCommands().filter((command) => command.kind === 'mesh');

/** Where the outline sits relative to the button node, in Godot's frame (y down). */
function outlineCentre(): [number, number] {
  const { tx, ty } = outlines()[0]!.transform!;
  return [tx, ty];
}

describe('TouchScreenButton texture', () => {
  it.each([false, true])(
    'draws a whole texture and an atlas region at their declared sizes (shader %s)',
    async (shaded) => {
      const view = (ref: string) =>
        scene(
          buttonNode({
            ...SHAPED,
            texture_normal: `SubResource("${ref}")`,
            ...(shaded && { material: 'SubResource("material")' }),
          }),
          {
            showCollisions: true,
            resources: [
              subResource('NoiseTexture2D', 'sheet', { width: '128', height: '48' }),
              subResource('AtlasTexture', 'atlas', { atlas: 'SubResource("sheet")' }),
              subResource('Shader', 'code', {
                code: '"shader_type canvas_item; void fragment(){ COLOR = vec4(UV, 0., 1.); }"',
              }),
              subResource('ShaderMaterial', 'material', { shader: 'SubResource("code")' }),
            ],
          }
        );
      const renderer = await ReactThreeTestRenderer.create(view('sheet'));
      for (const ref of ['sheet', 'atlas', 'sheet']) {
        await renderer.update(view(ref));
        await settleSlots();
        expect(onlySlot().texture).toBe(texture2DPlaceholder());
        const rect = { x: 0, y: 0, w: 128, h: 48 };
        expect(rects()[0]?.region).toMatchObject({
          rect,
          source: ref === 'atlas' ? rect : { x: 0, y: 0, w: 4, h: 4 },
        });
        expect(outlineCentre()).toEqual([64, 24]);
      }
      await renderer.unmount();
    }
  );

  it('centres a shape on a large atlas cell without building a crop just to size it', async () => {
    const crop = vi.spyOn(atlasBuild, 'rasterizeAtlasTexture').mockReturnValue(null);
    try {
      const renderer = await render(buttonNode({ ...SHAPED, texture_normal: 'SubResource("atlas")' }), {
        showCollisions: true,
        resources: [
          subResource('GradientTexture2D', 'sheet', { width: '128', height: '48' }),
          subResource('AtlasTexture', 'atlas', {
            atlas: 'SubResource("sheet")',
            region: 'Rect2(2, 1, 4096, 2048)',
            margin: 'Rect2(2, 3, 8, 4)',
            filter_clip: 'true',
          }),
        ],
      });
      expect(crop).not.toHaveBeenCalled();
      expect(rects()[0]?.region).toMatchObject({
        rect: { x: 2, y: 3, w: 4096, h: 2048 },
        source: { x: 2, y: 1, w: 4096, h: 2048 },
        clipUv: true,
      });
      expect(outlineCentre()).toEqual([2052, 1026]);
      await renderer.unmount();
    } finally {
      crop.mockRestore();
    }
  });

  it('puts the texture top-left at the node origin, whatever the Sprite2D default centres', async () => {
    await render(buttonNode(TEXTURED));

    const [rect] = rects();
    expect(rect!.kind === 'rect' && rect!.region.rect).toEqual({ x: 0, y: 0, w: 64, h: 32 });
  });

  it('draws nothing without a texture_normal', async () => {
    await render(buttonNode({}));

    expect(mountedSlots()).toHaveLength(0);
  });

  it('draws nothing for a null texture_normal', async () => {
    await render(buttonNode({ texture_normal: 'null' }));

    expect(mountedSlots()).toHaveLength(0);
  });

  it('tints the texture with modulate, as a Sprite2D does', async () => {
    await render(buttonNode({ ...TEXTURED, modulate: 'Color(0, 0, 0, 1)' }));

    expect(onlySlot().finalModulate).toMatchObject({ r: 0, g: 0, b: 0 });
  });

  it('keeps its children mounted when texture_normal is removed', async () => {
    const probe = <group name="Probe" />;
    const r = await render(buttonNode(TEXTURED), { children: probe });
    const before = r.scene.findByProps({ name: 'Probe' }).instance;

    await r.update(scene(buttonNode({}), { children: probe }));

    expect(r.scene.findByProps({ name: 'Probe' }).instance).toBe(before);
  });
});

describe('TouchScreenButton collision shape overlay', () => {
  it('draws no outline while Visible Collision Shapes is off', async () => {
    await render(buttonNode(SHAPED));

    expect(outlines()).toHaveLength(0);
  });

  it('draws the outline on the texture centre when Visible Collision Shapes is on', async () => {
    await render(buttonNode(SHAPED), { showCollisions: true });
    await ReactThreeTestRenderer.act(async () => {});

    expect(outlines().length).toBeGreaterThan(0);
    expect(outlineCentre()).toEqual([32, 16]);
  });

  it("draws the outline on the centre of the texture's size, an AtlasTexture's margin included", async () => {
    const shaped = { ...SHAPED, texture_normal: 'SubResource("AtlasTexture_1")' };
    await render(buttonNode(shaped), { showCollisions: true });
    await ReactThreeTestRenderer.act(async () => {});

    expect(outlineCentre()).toEqual([20, 10]);
  });

  it('draws the outline on the node origin when shape_centered is false', async () => {
    await render(buttonNode({ ...SHAPED, shape_centered: 'false' }), { showCollisions: true });

    expect(outlineCentre()).toEqual([0, 0]);
  });

  it('draws the outline on the node origin when there is no texture_normal', async () => {
    await render(buttonNode({ shape: 'SubResource("CircleShape2D_1")' }), {
      showCollisions: true,
    });

    expect(outlineCentre()).toEqual([0, 0]);
  });

  it('draws no outline when shape_visible is false', async () => {
    await render(buttonNode({ ...SHAPED, shape_visible: 'false' }), { showCollisions: true });

    expect(outlines()).toHaveLength(0);
  });

  it("tints the outline with the button's modulate, as it draws on the button's canvas item", async () => {
    await render(buttonNode({ ...SHAPED, modulate: 'Color(1, 0, 1, 1)' }), { showCollisions: true });

    expect(onlySlot().finalModulate).toMatchObject({ r: 1, g: 0, b: 1 });
  });

  it("draws the outline with no map, as Godot's shape draw binds no texture", async () => {
    await render(buttonNode(SHAPED), { showCollisions: true });

    expect(outlines().every((outline) => outline.kind === 'mesh' && outline.isUntextured)).toBe(true);
  });

  it('draws no outline where a touch-screen-only button draws nothing', async () => {
    await render(buttonNode({ ...SHAPED, visibility_mode: '1' }), {
      showCollisions: true,
      isRunningGame: true,
    });

    expect(outlines()).toHaveLength(0);
  });

  it('draws no outline without a shape', async () => {
    await render(buttonNode(TEXTURED), { showCollisions: true });

    expect(outlines()).toHaveLength(0);
  });
});

describe('TouchScreenButton visibility_mode', () => {
  const TOUCH_ONLY = { ...TEXTURED, visibility_mode: '1' };

  it('draws a touch-screen-only button in the editor', async () => {
    await render(buttonNode(TOUCH_ONLY));
    expect(rects()).toHaveLength(1);
  });

  it('draws no touch-screen-only button where the game runs with no touch screen', async () => {
    await render(buttonNode(TOUCH_ONLY), { isRunningGame: true });
    expect(rects()).toHaveLength(0);
  });

  it('draws a touch-screen-only button where the game runs on a touch screen', async () => {
    Object.defineProperty(window, 'ontouchstart', { value: null, configurable: true });
    try {
      await render(buttonNode(TOUCH_ONLY), { isRunningGame: true });
      expect(rects()).toHaveLength(1);
    } finally {
      delete (window as { ontouchstart?: unknown }).ontouchstart;
    }
  });

  it('draws an always-visible button where the game runs', async () => {
    await render(buttonNode(TEXTURED), { isRunningGame: true });
    expect(rects()).toHaveLength(1);
  });
});
