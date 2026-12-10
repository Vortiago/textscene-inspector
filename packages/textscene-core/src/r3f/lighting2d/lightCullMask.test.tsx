import { describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';

import { TscnParser } from '../../parser/TscnParser';
import { NodeDispatcher } from '../NodeDispatcher';
import { createFakeResourceLoader } from '../../resources/testing/createFakeResourceLoader';
import { underWhiteCanvasLighting } from './testing/whiteCanvasLighting';
import { mountedSlots } from '../canvasShader/slotProps.testkit';
import { SceneStack } from '../testing/SceneStack';
import { settleLoads } from '../testing/settleLoads';
import '../nodes'; // side-effect: registers every node's r3f component

vi.mock('../canvasShader/CanvasShaderSlot', async () =>
  (await import('../canvasShader/slotProps.testkit')).recordingSlotModule()
);

const COOKIE = 'res://light.png';

/** Every scene here shares one resolvable cookie, so every light registers. */
function scene(body: string, subResources = ''): string {
  return `[gd_scene format=3]
[ext_resource type="Texture2D" path="${COOKIE}" id="1"]
${subResources}
[node name="Root" type="Node2D"]
${body}`;
}

const LIGHT_ONLY_MATERIAL = `
[sub_resource type="CanvasItemMaterial" id="lightonly"]
light_mode = 2
`;

function panel(name: string, lightMask: string | null, x: number, material = ''): string {
  return `
[node name="${name}" type="Polygon2D" parent="."]
${lightMask === null ? '' : `light_mask = ${lightMask}\n`}${material}color = Color(0.7, 0.7, 0.7, 1)
polygon = PackedVector2Array(${x}, 0, ${x + 100}, 0, ${x + 100}, 100, ${x}, 100)`;
}

function light(name: string, cullMask: string | null, x: number): string {
  return `
[node name="${name}" type="PointLight2D" parent="."]
position = Vector2(${x}, 50)
${cullMask === null ? '' : `range_item_cull_mask = ${cullMask}\n`}texture = ExtResource("1")`;
}

type Rendered = Awaited<ReturnType<typeof render>>;

async function render(tscn: string) {
  sceneNames = { items: namesOfType(tscn, 'Polygon2D'), lights: namesOfType(tscn, 'PointLight2D') };
  const parsed = new TscnParser().parse(tscn);
  const fake = createFakeResourceLoader();
  const cookie = new THREE.Texture();
  (cookie as unknown as { image: { width: number; height: number } }).image = {
    width: 64,
    height: 64,
  };
  fake.textures.seed(COOKIE, cookie);

  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack workspace="2d" loader={fake.loader} scene={parsed}>
      {underWhiteCanvasLighting(<NodeDispatcher nodes={parsed.nodes} />)}
    </SceneStack>
  );
  await settleLoads();
  return renderer;
}

/** The names of the last scene's nodes of `type`, in tree order: an ordinal or a slot index points at one. */
let sceneNames = { items: [] as string[], lights: [] as string[] };

function namesOfType(tscn: string, type: string): string[] {
  return [...tscn.matchAll(new RegExp(`\\[node name="(\\w+)" type="${type}"`, 'g'))].map(
    (match) => match[1]!
  );
}

function lightingOf(name: string) {
  return mountedSlots()[sceneNames.items.indexOf(name)]!.lighting;
}

function isLit(name: string): boolean {
  return lightingOf(name)?.isLit === true;
}

/** The lights on the list of the item named `name`, or none while unlit. */
function lightsOn(name: string): string[] {
  return isLit(name) ? lightingOf(name)!.lights.map((ordinal) => sceneNames.lights[ordinal]!) : [];
}

// renderer_canvas_render_rd.cpp:2366
describe('2D light cull masks, through the dispatcher', () => {
  it('draws every light of a shared cull mask into one buffer', async () => {
    await render(scene(`${panel('P', null, 0)}${light('A', null, 40)}${light('B', null, 90)}`));
    expect(lightsOn('P')).toEqual(['A', 'B']);
  });

  it('draws lights of different cull masks into one buffer for an item both reach', async () => {
    // A MIX light mixes toward its colour from what the lights before it left, so the lights on
    // one item cannot be summed from separate buffers (`canvas.glsl:768-830`).
    await render(scene(`${panel('Both', '3', 0)}${light('Warm', null, 40)}${light('Cool', '2', 90)}`));
    expect(lightsOn('Both')).toEqual(['Warm', 'Cool']);
  });

  it('gives an item only the lights its light_mask selects', async () => {
    await render(
      scene(
        `${panel('OnlyWarm', null, 0)}${panel('OnlyCool', '2', 200)}` +
          `${light('Warm', null, 40)}${light('Cool', '2', 240)}`
      )
    );
    expect(lightsOn('OnlyWarm')).toEqual(['Warm']);
    expect(lightsOn('OnlyCool')).toEqual(['Cool']);
  });

  it('leaves an item no light reaches unlit', async () => {
    // The dungeon's painted shadow polygons: lit by nothing, so the shader falls back to the seed
    // and the item keeps its authored colour under the tint.
    await render(scene(`${panel('Neither', '512', 0)}${light('Warm', null, 40)}`));
    expect(isLit('Neither')).toBe(false);
  });

  it('gives a Light Only item the lights its light_mask selects', async () => {
    await render(
      scene(
        `${panel('Ordinary', '2', 0)}${panel('Masked', '2', 200, 'material = SubResource("lightonly")\n')}` +
          `${light('Warm', null, 40)}${light('Cool', '2', 240)}`,
        LIGHT_ONLY_MATERIAL
      )
    );
    expect(lightsOn('Masked')).toEqual(['Cool']);
  });

  it('keeps the item unlit while the canvas holds no light at all', async () => {
    await render(scene(panel('P', null, 0)));
    expect(isLit('P')).toBe(false);
  });

  it('draws every light, however many cull masks the canvas holds', async () => {
    const names = Array.from({ length: 9 }, (_unused, index) => `L${index}`);
    const lights = names.map((name, index) => light(name, String(1 << index), index * 40)).join('');
    await render(scene(`${panel('P', '511', 0)}${lights}`));
    expect(lightsOn('P')).toEqual(names);
  });
});

/**
 * Godot's per-item cap (`renderer_canvas_render_rd.cpp:2366-2385`): an item takes the first 15
 * positional lights in tree order whose rect meets its own.
 */
describe('the 15-light cap, through the dispatcher', () => {
  /**
   * Waits for the lights on `name` to settle at `expected`. The cap hands an item its lights in a
   * frame, and the item's re-render and the pass's re-plan land on later tasks.
   */
  async function expectLightsOn(renderer: Rendered, name: string, expected: string[]): Promise<void> {
    await vi.waitFor(
      async () => {
        await renderer.advanceFrames(1, 0);
        expect(lightsOn(name)).toEqual(expected);
      },
      { interval: 10 }
    );
  }

  const names = (count: number) => Array.from({ length: count }, (_unused, index) => `L${index}`);

  it('keeps the first 15 lights in tree order once more reach an item', async () => {
    const lights = names(17)
      .map((name) => light(name, null, 50))
      .join('');
    const renderer = await render(scene(`${panel('P', null, 0)}${lights}`));
    await expectLightsOn(renderer, 'P', names(15));
  });

  it('gives the slot of a light whose rect misses the item to the next light', async () => {
    // L0 misses the panel and adds nothing there, so the list keeps it beside the 16th light.
    const lights = names(16)
      .map((name, index) => light(name, null, index === 0 ? 1000 : 50))
      .join('');
    const renderer = await render(scene(`${panel('P', null, 0)}${lights}`));
    await expectLightsOn(renderer, 'P', names(16));
  });

  it('caps each item by its own rect', async () => {
    // Every light but L0 spans both panels. L0 sits over Left alone, so Right takes L15 in its place.
    const lights = names(16)
      .map((name, index) => light(name, null, index === 0 ? 20 : 100))
      .join('');
    const renderer = await render(scene(`${panel('Left', null, 0)}${panel('Right', null, 110)}${lights}`));
    await expectLightsOn(renderer, 'Left', names(15));
    await expectLightsOn(renderer, 'Right', names(16).slice(1));
  });
});

/** A lit panel with arbitrary extra property lines, under `parent`. */
function windowPanel(name: string, properties: string, parent = '.'): string {
  return `
[node name="${name}" type="Polygon2D" parent="${parent}"]
${properties}color = Color(0.7, 0.7, 0.7, 1)
polygon = PackedVector2Array(0, 0, 100, 0, 100, 100, 0, 100)`;
}

/** A light covering the whole scene, with arbitrary extra property lines. */
function windowLight(name: string, properties = ''): string {
  return `
[node name="${name}" type="PointLight2D" parent="."]
position = Vector2(50, 50)
${properties}texture = ExtResource("1")`;
}

/**
 * The z and layer windows, through the dispatcher. On Godot 4.6.3 (`unit-pointlight2d-range-z.tscn`,
 * `unit-pointlight2d-range-layer.tscn`) a `range_z_max = 4` light leaves a z_index-5 panel at the
 * bare canvas tint, and a default light leaves a panel in a bare CanvasLayer at its raw albedo.
 */
describe('2D light range windows, through the dispatcher', () => {
  it("culls an item whose z sits above the light's window", async () => {
    await render(
      scene(
        `${windowPanel('Inside', '')}${windowPanel('Above', 'z_index = 5\n')}` +
          windowLight('Torch', 'range_z_max = 4\n')
      )
    );
    expect(isLit('Inside')).toBe(true);
    expect(isLit('Above')).toBe(false);
  });

  it('holds the window at its bounds, which are inclusive', async () => {
    await render(
      scene(
        `${windowPanel('AtMax', 'z_index = 4\n')}${windowPanel('AtMin', 'z_index = -2\n')}` +
          `${windowPanel('BelowMin', 'z_index = -3\n')}` +
          windowLight('Torch', 'range_z_min = -2\nrange_z_max = 4\n')
      )
    );
    expect(isLit('AtMax')).toBe(true);
    expect(isLit('AtMin')).toBe(true);
    expect(isLit('BelowMin')).toBe(false);
  });

  it('accumulates z down the tree, the way _cull_canvas_item does', async () => {
    // `renderer_canvas_cull.cpp:816-820`, and measured: under a Node2D at
    // z_index 2 and a light at range_z_max = 4, a child at z_index 1 is lit and
    // one at z_index 3 is not.
    await render(
      scene(
        `\n[node name="ZParent" type="Node2D" parent="."]\nz_index = 2\n` +
          `${windowPanel('Rel1', 'z_index = 1\n', 'ZParent')}` +
          `${windowPanel('Rel3', 'z_index = 3\n', 'ZParent')}` +
          `${windowPanel('Abs3', 'z_index = 3\nz_as_relative = false\n', 'ZParent')}` +
          windowLight('Torch', 'range_z_max = 4\n')
      )
    );
    expect(isLit('Rel1')).toBe(true);
    expect(isLit('Rel3')).toBe(false);
    // z_as_relative = false discards the parent's contribution entirely.
    expect(isLit('Abs3')).toBe(true);
  });

  it('withholds a default light from a default CanvasLayer', async () => {
    // A CanvasLayer is its own canvas at `layer` 1, and Godot's default light window is 0..0, so
    // the HUD keeps its raw albedo while the world lights.
    await render(
      scene(
        `${windowPanel('WorldPanel', '')}\n[node name="Hud" type="CanvasLayer" parent="."]\n` +
          `${windowPanel('HudPanel', '', 'Hud')}` +
          windowLight('Torch')
      )
    );
    expect(isLit('WorldPanel')).toBe(true);
    expect(isLit('HudPanel')).toBe(false);
  });

  it("reaches a CanvasLayer once the light's layer window includes it", async () => {
    await render(
      scene(
        `${windowPanel('WorldPanel', '')}\n[node name="Hud" type="CanvasLayer" parent="."]\nlayer = 3\n` +
          `${windowPanel('HudPanel', '', 'Hud')}` +
          windowLight('Torch', 'range_layer_min = 3\nrange_layer_max = 3\n')
      )
    );
    // The window moved off the world canvas, so the two swap.
    expect(isLit('WorldPanel')).toBe(false);
    expect(isLit('HudPanel')).toBe(true);
  });

  it('lists a narrower light only for the items inside its window', async () => {
    // The accumulation is a screen-space sum, so a light that reaches fewer items than its
    // neighbour cannot be excluded per fragment afterwards: the items take different lists.
    await render(
      scene(
        `${windowPanel('Low', '')}${windowPanel('High', 'z_index = 5\n')}` +
          `${windowLight('Wide')}${windowLight('Narrow', 'range_z_max = 4\n')}`
      )
    );
    expect(lightsOn('Low')).toEqual(['Wide', 'Narrow']);
    expect(lightsOn('High')).toEqual(['Wide']);
  });
});
