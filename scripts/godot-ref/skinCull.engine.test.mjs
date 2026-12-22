import { expect, it } from 'vitest';
import { skinnedRigGlb } from '../../packages/textscene-core/src/resources/formats/glb/testing/skinnedRigGlb.ts';
import {
  ribbonBonesText,
  ribbonScene,
} from '../../packages/textscene-core/src/nodes/3d/testing/skinnedRibbon.testkit.ts';
import { SPAWN_BACKSTOP_MS } from './run.mjs';
import {
  FRAMES_BEFORE_READ,
  printedField,
  requireGodotVersion,
  runGodotScript,
} from '../godot-probes/godotRun.mjs';

const probe = `extends Node

func picture():
    for i in ${FRAMES_BEFORE_READ}:
        await RenderingServer.frame_post_draw
    return get_viewport().get_texture().get_image().get_data()

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    print("RENDERER ", RenderingServer.get_current_rendering_method())
    var camera = Camera3D.new()
    camera.projection = Camera3D.PROJECTION_ORTHOGONAL
    camera.size = 2
    camera.position = Vector3(0.5, 0.5, 11)
    add_child(camera)
    var empty = await picture()
    var doc = GLTFDocument.new()
    var state = GLTFState.new()
    if doc.append_from_file("res://rig.glb", state) != OK:
        get_tree().quit(1)
        return
    var rig = doc.generate_scene(state)
    add_child(rig)
    var body = rig.find_child("Body", true, false)
    var material = StandardMaterial3D.new()
    material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
    material.cull_mode = BaseMaterial3D.CULL_DISABLED
    body.material_override = material
    var shown = await picture()
    var states = { "rig": shown != empty }
    body.visibility_range_end = 10
    states["short"] = await picture() == empty
    body.visibility_range_end = 20
    states["medium"] = await picture() == shown
    var skeleton = body.get_parent()
    var hip = skeleton.find_bone("Hip")
    var rest = skeleton.get_bone_pose_position(hip)
    skeleton.set_bone_pose_position(hip, rest + Vector3(0, 0, -15))
    states["moved"] = await picture() == empty
    skeleton.set_bone_pose_position(hip, rest)
    states["returned"] = await picture() == shown
    body.visibility_range_end = 60
    states["long"] = await picture() == shown
    rig.free()

    var ribbon = load("res://ribbon.tscn").instantiate()
    var shader = Shader.new()
    shader.code = "shader_type spatial; render_mode unshaded, cull_disabled; void vertex(){ VERTEX.x -= 4.0; }"
    var displaced = ShaderMaterial.new()
    displaced.shader = shader
    var mesh = ribbon.get_node("Mesh")
    mesh.material_override = displaced
    mesh.position.x = 4.0
    add_child(ribbon)
    states["outside"] = await picture() == empty
    mesh.extra_cull_margin = 4.0
    states["margin"] = await picture() != empty
    mesh.extra_cull_margin = 0.0
    states["restored"] = await picture() == empty
    ribbon.free()

    var short_rig = load("res://short.tscn").instantiate()
    var short_mesh = short_rig.get_node("Mesh")
    short_mesh.material_override = material
    add_child(short_rig)
    states["no_bounds"] = await picture() == empty
    short_mesh.extra_cull_margin = 1.0
    states["grown"] = await picture() != empty
    short_mesh.extra_cull_margin = 0.0
    short_mesh.custom_aabb = AABB(Vector3(-1, -1, -1), Vector3(2, 2, 2))
    states["custom"] = await picture() != empty
    print("STATES ", JSON.stringify(states))
    get_tree().quit()
`;

it(
  'uses the posed mesh for visibility range and honours extra cull margin on a skinned mesh',
  async () => {
    const files = {
      'rig.glb': new Uint8Array(skinnedRigGlb([0, 0, -30])),
      'ribbon.tscn': ribbonScene(),
      'short.tscn': ribbonScene({ bones: ribbonBonesText(3) }),
    };
    const output = await runGodotScript(probe, files, {
      arguments: ['--rendering-method', 'forward_plus', '--disable-vsync', '--quit-after', '120'],
    });
    requireGodotVersion(printedField(output, 'VERSION '));
    expect(printedField(output, 'RENDERER ')).toBe('forward_plus');
    expect(JSON.parse(printedField(output, 'STATES '))).toEqual({
      rig: true,
      short: true,
      medium: true,
      moved: true,
      returned: true,
      long: true,
      outside: true,
      margin: true,
      restored: true,
      no_bounds: true,
      grown: true,
      custom: true,
    });
  },
  2 * SPAWN_BACKSTOP_MS
);
