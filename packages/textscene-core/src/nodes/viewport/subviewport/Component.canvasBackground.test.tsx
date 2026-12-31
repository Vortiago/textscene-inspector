/**
 * Under BG_KEEP a viewport draws its 3D render over the colour its buffer already holds
 * (`render_forward_clustered.cpp:2020-2030`), so it clears none.
 * Under BG_CANVAS a viewport draws the canvas layers up to `background_canvas_max_layer` as the
 * background of its 3D render, and the layers above over it (`renderer_viewport.cpp:339-380`, `:650-715`).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { BackgroundMode } from '../../../godot/scene/environment';
import { DebugDraw, SubViewportClearMode } from '../../../godot/scene/viewport';
import { drawsOf, framesOf, type PassDraw } from './viewportPasses.testkit';

import '../../../r3f/nodes/index';
import '../../../r3f/controls/index';

const WORLD_SCENE = 'Canvas::world';

/** A 3D viewport under background mode `mode`: an item in the world canvas, and one in a CanvasLayer at layer 5. */
function viewportWith(mode: number, maxLayer = 0): string {
  return `[gd_scene format=3]

[sub_resource type="Environment" id="Canvas"]
background_mode = ${mode}
background_canvas_max_layer = ${maxLayer}

[node name="Root" type="Node2D"]

[node name="View" type="SubViewport" parent="."]
render_target_update_mode = 4
size = Vector2i(200, 150)

[node name="WorldEnvironment" type="WorldEnvironment" parent="View"]
environment = SubResource("Canvas")

[node name="Camera3D" type="Camera3D" parent="View"]

[node name="Box" type="MeshInstance3D" parent="View"]

[node name="Behind" type="Polygon2D" parent="View"]
polygon = PackedVector2Array(0, 0, 100, 0, 100, 100)

[node name="Layer" type="CanvasLayer" parent="View"]
layer = 5

[node name="Front" type="Polygon2D" parent="View/Layer"]
polygon = PackedVector2Array(0, 0, 100, 0, 100, 100)
`;
}

const drawing = (draws: PassDraw[], name: string): number =>
  draws.findIndex((d) => d.scene.name !== WORLD_SCENE && d.reached.includes(name));

describe('a 3D SubViewport under the Canvas background mode', () => {
  beforeAll(() => import('../../../r3f/viewportRender/CanvasOverWorld'));

  it('draws the layers up to the max layer behind the world and the rest over it', async () => {
    const draws = await drawsOf(viewportWith(3, 0));
    const behind = drawing(draws, 'Behind');
    const world = draws.findIndex((d) => d.scene.name === WORLD_SCENE);
    const front = drawing(draws, 'Front');
    expect(behind, 'a draw of the world canvas').toBeGreaterThanOrEqual(0);
    expect(world, 'a draw of the world').toBeGreaterThan(behind);
    expect(front, 'a draw of the layer').toBeGreaterThan(world);
    expect(draws[behind]!.reached).not.toContain('Front');
    expect(draws[front]!.reached).not.toContain('Behind');
  });

  it('shows the world the target of the canvas it drew behind it as its background', async () => {
    const draws = await drawsOf(viewportWith(3, 0));
    const world = draws.find((d) => d.scene.name === WORLD_SCENE)!;
    expect((world.background as THREE.Texture).name).toBe('View::canvas::target');
  });

  it('draws a layer above the max layer over the world even when the max layer is low', async () => {
    const draws = await drawsOf(viewportWith(3, -3));
    const world = draws.findIndex((d) => d.scene.name === WORLD_SCENE);
    expect(drawing(draws, 'Behind')).toBeGreaterThan(world);
  });

  it('draws every layer behind the world when the max layer is above them all', async () => {
    const draws = await drawsOf(viewportWith(3, 9));
    const world = draws.findIndex((d) => d.scene.name === WORLD_SCENE);
    expect(drawing(draws, 'Front')).toBeLessThan(world);
  });
});

/**
 * Layers outside the viewport rank differently from the viewport's own, which holds a Control under
 * layer 3, the first at or above the max layer, and one under layer 7. Godot gives each viewport its
 * own canvas map, so the first draws behind the world and the second over it.
 */
const OUTER_LAYERS_AND_INNER_CONTROLS = `[gd_scene format=3]

[sub_resource type="Environment" id="Canvas"]
background_mode = 3
background_canvas_max_layer = 3

[node name="Root" type="Node2D"]

[node name="One" type="CanvasLayer" parent="."]
layer = 1

[node name="Two" type="CanvasLayer" parent="."]
layer = 2

[node name="Four" type="CanvasLayer" parent="."]
layer = 4

[node name="Five" type="CanvasLayer" parent="."]
layer = 5

[node name="Six" type="CanvasLayer" parent="."]
layer = 6

[node name="View" type="SubViewport" parent="."]
render_target_update_mode = 4
size = Vector2i(200, 150)

[node name="WorldEnvironment" type="WorldEnvironment" parent="View"]
environment = SubResource("Canvas")

[node name="Camera3D" type="Camera3D" parent="View"]

[node name="Box" type="MeshInstance3D" parent="View"]

[node name="Three" type="CanvasLayer" parent="View"]
layer = 3

[node name="Behind" type="ColorRect" parent="View/Three"]
offset_right = 100.0
offset_bottom = 100.0

[node name="Seven" type="CanvasLayer" parent="View"]
layer = 7

[node name="Over" type="ColorRect" parent="View/Seven"]
offset_right = 100.0
offset_bottom = 100.0
`;

describe('a 3D SubViewport whose scene declares other canvas layers', () => {
  beforeAll(() =>
    Promise.all([import('./ViewportControls'), import('../../../r3f/viewportRender/CanvasOverWorld')])
  );

  it('ranks the Controls of its layers by its own layers', async () => {
    const draws = await drawsOf(OUTER_LAYERS_AND_INNER_CONTROLS);
    const world = draws.findIndex((d) => d.scene.name === WORLD_SCENE);
    expect(drawing(draws, 'ColorRect:Behind')).toBeLessThan(world);
    expect(drawing(draws, 'ColorRect:Over')).toBeGreaterThan(world);
  });
});

describe('a 3D SubViewport under the Keep background mode', () => {
  it('draws its world over the colour its buffer holds, clearing none', async () => {
    const draws = await drawsOf(viewportWith(4));
    const world = draws.find((d) => d.scene.name === WORLD_SCENE)!;
    expect(world.clearsColor).toBe(false);
  });

  it('clears the colour of its world under every other mode', async () => {
    const draws = await drawsOf(viewportWith(1));
    const world = draws.find((d) => d.scene.name === WORLD_SCENE)!;
    expect(world.clearsColor).toBe(true);
  });
});

describe('the clear of a SubViewport', () => {
  const CAMERA = '[node name="Camera3D" type="Camera3D" parent="View"]\n';
  const BLACK = '000000';
  const PROJECT_DEFAULT = '4d4d4d';

  const inDebugMode = (scene: string, mode: number) =>
    scene.replace('size =', `debug_draw = ${mode}\nsize =`);
  const worldOf = (draws: PassDraw[]) => draws.find((draw) => draw.scene.name === WORLD_SCENE)!;

  it('is black under a sky (render_forward_clustered.cpp:2017)', async () => {
    const world = worldOf(await drawsOf(viewportWith(BackgroundMode.BG_SKY)));
    expect(world.clearColor).toBe(BLACK);
  });

  it('is its own under Canvas with no layer behind the world (:2022)', async () => {
    const world = worldOf(await drawsOf(viewportWith(BackgroundMode.BG_CANVAS, -3)));
    expect(world.clearColor).toBe(PROJECT_DEFAULT);
  });

  it.each([BackgroundMode.BG_CANVAS, BackgroundMode.BG_KEEP])(
    'is black with no canvas behind it in the Overdraw debug mode under background_mode %i (:1984)',
    async (mode) => {
      const world = worldOf(await drawsOf(inDebugMode(viewportWith(mode), DebugDraw.OVERDRAW)));
      expect([world.clearColor, world.clearsColor, world.background]).toEqual([BLACK, true, null]);
    }
  );

  it('hides the layers behind the world in the Overdraw debug mode, and draws the rest over it', async () => {
    const draws = await drawsOf(inDebugMode(viewportWith(3, 0), DebugDraw.OVERDRAW));
    expect(drawing(draws, 'Behind')).toBe(-1);
    expect(drawing(draws, 'Front')).toBeGreaterThan(-1);
  });

  it.each([BackgroundMode.BG_SKY, BackgroundMode.BG_KEEP])(
    'is its own in the target itself with no camera under background_mode %i, below every layer (renderer_viewport.cpp:380)',
    async (mode) => {
      const clears: unknown[] = [];
      const scene = inDebugMode(viewportWith(mode).replace(CAMERA, ''), DebugDraw.OVERDRAW);
      const [draws] = await framesOf(scene, 1, (_frame, { gl, draws }) => {
        vi.spyOn(gl, 'clear').mockImplementation((color) => {
          const cleared = gl.getClearColor(new THREE.Color()).getHexString();
          clears.push([gl.getRenderTarget()?.texture.name, color, cleared, draws.length]);
        });
      });
      expect(clears).toEqual([['View::target', true, PROJECT_DEFAULT, 0]]);
      expect(draws!.map((draw) => draw.bound?.texture.name)).toEqual(['Canvas2D::frame', 'View::target']);
      expect(draws![0]!.reached).toEqual(expect.arrayContaining(['Behind', 'Front']));
    }
  );

  it.each([
    { clearMode: SubViewportClearMode.ALWAYS, clearsByFrame: [1, 1] },
    { clearMode: SubViewportClearMode.NEVER, clearsByFrame: [0, 0] },
    { clearMode: SubViewportClearMode.ONCE, clearsByFrame: [1, 0] },
  ])(
    'comes $clearsByFrame times a frame with no camera under render_target_clear_mode $clearMode (renderer_viewport.cpp:373)',
    async ({ clearMode, clearsByFrame }) => {
      const scene = viewportWith(1)
        .replace(CAMERA, '')
        .replace('size =', `render_target_clear_mode = ${clearMode}\nsize =`);
      const clears = [0, 0];
      await framesOf(scene, 2, (frame, { gl }) => {
        vi.spyOn(gl, 'clear').mockImplementation(() => void clears[frame]!++);
      });
      expect(clears).toEqual(clearsByFrame);
    }
  );

  it('is its own in 2D, whatever the debug mode', async () => {
    const flat = viewportWith(1)
      .replace(CAMERA, '')
      .replace(/\[node name="(Box|WorldEnvironment)".*\n(environment.*\n)?/g, '');
    const draws = await drawsOf(inDebugMode(flat, DebugDraw.OVERDRAW));
    const canvas = draws.find((draw) => draw.reached.includes('Behind'))!;
    expect([canvas.scene.name, canvas.clearColor]).toEqual(['View::offscreen', PROJECT_DEFAULT]);
  });
});

describe('a 3D SubViewport under the Canvas background mode with no camera (renderer_viewport.cpp:650)', () => {
  function drawsWith(property: string): Promise<PassDraw[]> {
    const scene = viewportWith(3, 0).replace('[node name="Camera3D" type="Camera3D" parent="View"]\n', '');
    return drawsOf(scene.replace('size =', `${property}\nsize =`));
  }
  const backdropOf = (draw: PassDraw) => (draw.background as THREE.Texture | null)?.name;

  it('draws an empty world over the layers behind it', async () => {
    const draws = await drawsWith(`debug_draw = ${DebugDraw.DISABLED}`);
    const world = draws.findIndex((draw) => backdropOf(draw) === 'View::canvas::target');
    expect(draws[world]!.reached).toEqual([]);
    expect(drawing(draws, 'Behind')).toBeLessThan(world);
    const front = drawing(draws, 'Front');
    expect(front).toBeGreaterThan(world);
    expect(draws[front]!.reached).not.toContain('Behind');
  });

  it('tonemaps the world into the target before the layers over it', async () => {
    const draws = await drawsWith(`debug_draw = ${DebugDraw.DISABLED}`);
    const bound = draws.map((draw) => draw.bound?.texture.name);
    expect(bound).toEqual([
      'Canvas2D::frame',
      'View::canvas::target',
      'View::world',
      'View::target',
      'Canvas2D::frame',
      'View::target',
    ]);
  });

  it('clears the canvas behind the world as the viewport does', async () => {
    const draws = await drawsWith('render_target_clear_mode = 1');
    expect(draws[drawing(draws, 'Behind')]!.clearColor).toBe('000000');
  });

  it('draws the layers over the world alone in the Overdraw debug mode', async () => {
    const draws = await drawsWith(`debug_draw = ${DebugDraw.OVERDRAW}`);
    const [world] = draws;
    expect([world!.clearColor, world!.background, world!.reached]).toEqual(['000000', null, []]);
    expect(drawing(draws, 'Behind')).toBe(-1);
    expect(drawing(draws, 'Front')).toBeGreaterThan(0);
  });
});
