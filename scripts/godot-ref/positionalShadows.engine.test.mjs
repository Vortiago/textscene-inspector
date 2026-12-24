import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import * as THREE from 'three';
import { SPAWN_BACKSTOP_MS } from './run.mjs';
import { printedField, requireGodotVersion, runGodotScript } from '../godot-probes/godotRun.mjs';
import { transpileSpatial } from '../../packages/textscene-core/src/shaders/spatial/transpileSpatial';
import { degToRad } from '../../packages/textscene-core/src/godot/math/math';
import { sceneLights } from '../../packages/textscene-core/src/shaders/shadows/directional/lightLists';
import { positionalShadowUserData } from '../../packages/textscene-core/src/shaders/shadows/positional/declaration';
import { DEFAULT_SHADOW_QUALITY } from '../../packages/textscene-core/src/godot/rendering/lights/softShadowKernel';
import { fitScenePositionalShadows } from '../../packages/textscene-core/src/shaders/shadows/positional/fitScenePositionalShadows';
import { PositionalUpdates } from '../../packages/textscene-core/src/shaders/shadows/positional/positionalUpdates';
import { ViewportShadowAtlas } from '../../packages/textscene-core/src/shaders/shadows/positional/viewportShadowAtlas';

// shader_compiler.cpp:770-772,969-976 checks the function containing TIME.
const timedShaders = {
  vertex: 'void vertex() { VERTEX.x += 0.01 * sin(TIME); }',
  helper: 'float sway() { return sin(TIME); } void vertex() { VERTEX.x += 0.01 * sway(); }',
  argument: 'float sway(float t) { return sin(t); } void vertex() { VERTEX.x += 0.01 * sway(TIME); }',
  discard: 'void fragment() { if (sin(TIME) < 0.0) discard; }',
  discard_helper: 'float sway() { return sin(TIME); } void fragment() { if (sway() < 0.0) discard; }',
  colour: 'void fragment() { ALBEDO = vec3(sin(TIME)); }',
};

async function runForwardPlus(script, files = {}) {
  const output = await runGodotScript(script, files, {
    arguments: ['--rendering-method', 'forward_plus', '--disable-vsync'],
  });
  requireGodotVersion(printedField(output, 'VERSION '));
  expect(printedField(output, 'RENDERER ')).toBe('forward_plus');
  return output;
}

const sharedWorld = `extends Node

func sample(views, moving = null):
    var frames = []
    for i in 5:
        if moving != null:
            moving.position.x += 0.1
        await RenderingServer.frame_post_draw
        var counts = []
        for view in views:
            counts.append(view.get_render_info(Viewport.RENDER_INFO_TYPE_SHADOW, Viewport.RENDER_INFO_OBJECTS_IN_FRAME))
        frames.append(counts)
    return frames

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    print("RENDERER ", RenderingServer.get_current_rendering_method())
    var scene = load("res://shared.tscn").instantiate()
    add_child(scene)
    var views = [scene.get_node("Left/View"), scene.get_node("Right/View")]
    var box = views[0].get_node("Box")
    var result = {}
    result.initial = await sample(views)
    result.idle = await sample(views)
    result.motion = await sample(views, views[1].get_node("Box"))
    result.rest = await sample(views)
    box.position.x = 22
    result.crossing = await sample(views)
    result.settled = await sample(views)
    print("VIEWS ", JSON.stringify(result))
    get_tree().quit()
`;

it(
  'keeps both Forward+ maps at rest in the shared-world budget scene and updates the new light on entry',
  async () => {
    const scene = new URL('../../scenes/fixtures/perf-sub-viewport-shared-shadows.tscn', import.meta.url);
    const output = await runForwardPlus(sharedWorld, { 'shared.tscn': await readFile(scene, 'utf8') });
    const { initial, idle, motion, rest, crossing, settled } = JSON.parse(printedField(output, 'VIEWS '));
    for (const view of [0, 1]) expect(initial.some((counts) => counts[view] > 0)).toBe(true);
    for (const frames of [idle, motion, rest, settled]) expect(frames).toHaveLength(5);
    for (const [left, right] of motion) {
      expect(left).toBe(0);
      expect(right).toBeGreaterThan(0);
    }
    expect(crossing.some(([, right]) => right > 0)).toBe(true);
    for (const quiet of [idle, rest.slice(-3), settled]) {
      for (const counts of quiet) expect(counts).toEqual([0, 0]);
    }
  },
  2 * SPAWN_BACKSTOP_MS
);

// One box in the view and one outside, both wholly inside a single face of all three lights.
const probe = `extends Node

func caster(x: float):
    var mesh := MeshInstance3D.new()
    mesh.mesh = BoxMesh.new()
    mesh.scale = Vector3.ONE * 0.25
    mesh.position = Vector3(x, 0, -2)
    add_child(mesh)
    return mesh

func sample():
    var counts = []
    for i in 5:
        await RenderingServer.frame_post_draw
        counts.append(get_viewport().get_render_info(Viewport.RENDER_INFO_TYPE_SHADOW, Viewport.RENDER_INFO_OBJECTS_IN_FRAME))
    return counts

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    print("RENDERER ", RenderingServer.get_current_rendering_method())
    var camera := Camera3D.new()
    camera.set_orthogonal(4, 0.1, 100)
    camera.position.z = 8
    add_child(camera)
    var box = caster(0)
    caster(3)
    for kind in ["spot", "cube", "dual"]:
        var light
        if kind == "spot":
            light = SpotLight3D.new()
            light.spot_range = 8
            light.spot_angle = 50
        else:
            light = OmniLight3D.new()
            light.omni_range = 8
            light.omni_shadow_mode = OmniLight3D.SHADOW_CUBE if kind == "cube" else OmniLight3D.SHADOW_DUAL_PARABOLOID
        light.position.z = 2
        light.shadow_enabled = true
        add_child(light)
        await sample()
        var result = {}
        result.idle = await sample()
        box.position.x = 0.5
        result.caster = await sample()
        camera.position.x = 0.25
        result.camera = await sample()
        light.position.y = 0.25
        result.light = await sample()
        light.light_energy = 0.5
        result.energy = await sample()
        box.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
        result.cast_off = await sample()
        box.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
        result.cast_on = await sample()
        box.visible = false
        result.hidden = await sample()
        box.visible = true
        result.shown = await sample()
        remove_child(box)
        result.removed = await sample()
        add_child(box)
        result.added = await sample()
        if kind == "spot":
            var shaders = ${JSON.stringify(timedShaders)}
            for key in shaders:
                var custom := ShaderMaterial.new()
                var shader := Shader.new()
                shader.code = "shader_type spatial; " + shaders[key]
                custom.shader = shader
                box.material_override = custom
                await sample()
                result[key] = await sample()
            box.material_override = null
        print(kind, " ", JSON.stringify(result))
        light.free()
        box.position.x = 0
        camera.position.x = 0
    get_tree().quit()
`;

function preview(kind) {
  const scene = new THREE.Scene();
  const view = new THREE.OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  view.position.z = 8;
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25));
  box.castShadow = true;
  box.position.z = -2;
  const outside = box.clone();
  outside.position.x = 3;
  const light =
    kind === 'spot'
      ? new THREE.SpotLight(0xffffff, 1, 8, degToRad(50))
      : new THREE.PointLight(0xffffff, 1, 8);
  light.position.set(0, 0, 2);
  light.castShadow = true;
  light.userData = positionalShadowUserData({
    normalBias: 1,
    qualityRadius: DEFAULT_SHADOW_QUALITY.radius,
    isDualParaboloid: kind === 'dual',
  });
  scene.add(box, outside, light);
  const viewport = new ViewportShadowAtlas();
  const updates = new PositionalUpdates();
  let frame = 0;
  const draw = () => {
    scene.updateMatrixWorld();
    view.updateMatrixWorld();
    frame++;
    fitScenePositionalShadows(sceneLights(scene), view, viewport, frame * 16);
    const selected = updates.select([light], scene, view, frame);
    let count = 0;
    if (selected.length) {
      const half = light.shadow.halfLights?.find((h) => h.shadow.pass === 0);
      const shadow = half?.shadow ?? light.shadow;
      if (kind === 'spot') shadow.updateMatrices(light);
      else if (half) shadow.updateMatrices(half);
      else {
        const camera = shadow.camera;
        camera.position.copy(light.position);
        camera.updateMatrixWorld();
        shadow
          .getFrustum()
          .setFromProjectionMatrix(
            new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          );
      }
      count = scene.children.filter(
        (caster) =>
          caster.isMesh && caster.visible && caster.castShadow && shadow.getFrustum().intersectsObject(caster)
      ).length;
    }
    updates.completePass(true);
    return count;
  };
  const sample = () => Array.from({ length: 5 }, draw);
  try {
    sample();
    const idle = sample();
    box.position.x = 0.5;
    const caster = sample();
    view.position.x = 0.25;
    const camera = sample();
    light.position.y = 0.25;
    const moving = sample();
    light.intensity = 0.5;
    const result = { idle, caster, camera, light: moving, energy: sample() };
    box.castShadow = false;
    result.cast_off = sample();
    box.castShadow = true;
    result.cast_on = sample();
    box.visible = false;
    result.hidden = sample();
    box.visible = true;
    result.shown = sample();
    scene.remove(box);
    result.removed = sample();
    scene.add(box);
    result.added = sample();
    if (kind === 'spot') {
      for (const [key, code] of Object.entries(timedShaders)) {
        box.material = transpileSpatial('shader_type spatial; ' + code).material;
        sample();
        result[key] = sample();
      }
    }
    return result;
  } finally {
    viewport.dispose();
  }
}

it(
  'matches the Forward+ update frames and caster counts for a moving caster, camera, light and timed shader',
  async () => {
    const output = await runForwardPlus(probe);
    for (const kind of ['spot', 'cube', 'dual']) {
      const reference = JSON.parse(printedField(output, kind + ' '));
      expect(reference.caster).toEqual([1, 2, 0, 0, 0]);
      if (kind === 'spot') {
        expect(reference.helper).toEqual([0, 0, 0, 0, 0]);
        expect(reference.argument).toEqual([1, 1, 1, 1, 1]);
      }
      expect.soft(preview(kind), kind).toEqual(reference);
    }
  },
  2 * SPAWN_BACKSTOP_MS
);
