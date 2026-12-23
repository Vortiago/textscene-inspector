import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { skinnedRigGlb } from '../../packages/textscene-core/src/resources/formats/glb/testing/skinnedRigGlb.ts';
import { mixedSkinScene } from '../../packages/textscene-core/src/nodes/3d/testing/mixedSkin.testkit.ts';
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

const partsProbe = `extends Node

func picture():
    for i in ${FRAMES_BEFORE_READ}:
        await RenderingServer.frame_post_draw
    var image = get_viewport().get_texture().get_image()
    var half_size = Vector2i(image.get_width(), image.get_height() / 2)
    return [
        image.get_region(Rect2i(Vector2i.ZERO, half_size)).get_data(),
        image.get_region(Rect2i(Vector2i(0, half_size.y), half_size)).get_data(),
    ]

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    print("RENDERER ", RenderingServer.get_current_rendering_method())
    var scene = load("res://parts.tscn").instantiate()
    var camera = scene.get_node("Camera3D")
    camera.position.x = 0.75
    camera.size = 1.5
    var mesh = scene.get_node("Mesh")
    var rig = scene.get_node("Rig")
    mesh.hide()
    add_child(scene)
    var empty = await picture()
    mesh.show()
    var posed = await picture()
    var states = { "points": posed[0] != empty[0], "line": posed[1] != empty[1] }
    rig.set_bone_pose_position(0, Vector3.ZERO)
    states["rest"] = await picture() == empty
    rig.set_bone_pose_position(0, Vector3(6, 0, 0))
    states["returned"] = await picture() == posed
    mesh.skeleton = NodePath("")
    states["unbound"] = await picture() == empty
    print("STATES ", JSON.stringify(states))
    get_tree().quit()
`;

it(
  'poses the points and line strip after a rigid first surface and releases them on unbind',
  async () => {
    const scene = new URL('../../scenes/fixtures/unit-array-mesh-skinned-parts.tscn', import.meta.url);
    const output = await runGodotScript(
      partsProbe,
      { 'parts.tscn': await readFile(scene, 'utf8') },
      {
        arguments: ['--rendering-method', 'forward_plus', '--disable-vsync', '--quit-after', '120'],
      }
    );
    requireGodotVersion(printedField(output, 'VERSION '));
    expect(printedField(output, 'RENDERER ')).toBe('forward_plus');
    expect(JSON.parse(printedField(output, 'STATES '))).toEqual({
      points: true,
      line: true,
      rest: true,
      returned: true,
      unbound: true,
    });
  },
  2 * SPAWN_BACKSTOP_MS
);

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

    var indexed = GLTFState.new()
    if doc.append_from_file("res://indexed.glb", indexed) != OK:
        get_tree().quit(1)
        return
    var second = doc.generate_scene(indexed)
    add_child(second)
    var triangle = second.find_child("Body", true, false)
    var rigid = second.find_child("Rigid", true, false)
    rigid.hide()
    triangle.material_override = material
    triangle.visibility_range_end = 20
    states["indexed"] = await picture() == shown
    triangle.hide()
    rigid.show()
    rigid.material_override = material
    rigid.visibility_range_end = 20
    states["rigid"] = await picture() == shown
    rigid.visibility_range_end = 10
    states["rigid_short"] = await picture() == empty
    second.free()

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
    short_rig.free()

    var mixed = load("res://mixed.tscn").instantiate()
    mixed.get_node("Mesh").material_override = material
    camera.position = Vector3(0, 0, 11)
    add_child(mixed)
    var joint = mixed.get_node("Rig")
    var upper = await picture()
    states["posed"] = upper != empty
    var mixed_mesh = mixed.get_node("Mesh")
    var surface = mixed_mesh.mesh.get("_surfaces")[1]
    var stored = surface["bone_aabbs"][0]
    var unused = AABB(Vector3.ZERO, -Vector3.ONE)
    surface["bone_aabbs"] = [null, unused, stored]
    var converted = ArrayMesh.new()
    converted.set("_surfaces", [surface])
    states["bone_boxes"] = converted.get("_surfaces")[0]["bone_aabbs"] == [AABB(), unused, stored]
    mixed_mesh.visibility_range_end = 11.15
    states["merged_range"] = await picture() == empty
    mixed_mesh.visibility_range_end = 0.0
    joint.set_bone_pose_position(0, Vector3.ZERO)
    states["rest"] = await picture() == empty
    joint.set_bone_pose_position(0, Vector3(6, 0, 0))
    states["reposed"] = await picture() == upper
    camera.position.x = -6
    states["no_instance_buffer"] = await picture() == empty
    mixed_mesh.skeleton = NodePath("")
    var unbound = await picture()
    states["unbound"] = unbound != empty and unbound != upper
    mixed.free()

    camera.position.x = 6
    for which in ["first", "last"]:
        var pair = load("res://" + which + ".tscn").instantiate()
        var pair_mesh = pair.get_node("Mesh")
        pair_mesh.material_override = material
        add_child(pair)
        states[which + "_posed"] = await picture() == upper
        pair_mesh.visibility_range_end = 11.2
        states[which + "_visible"] = await picture() == upper
        pair.free()
    print("STATES ", JSON.stringify(states))
    get_tree().quit()
`;

it(
  'uses the posed mesh for visibility range and honours extra cull margin on a skinned mesh',
  async () => {
    const files = {
      'rig.glb': new Uint8Array(skinnedRigGlb([0, 0, -30])),
      'indexed.glb': new Uint8Array(skinnedRigGlb([0, 0, -30], { unusedVertex: true })),
      'ribbon.tscn': ribbonScene(),
      'short.tscn': ribbonScene({ bones: ribbonBonesText(3) }),
      'mixed.tscn': mixedSkinScene(),
      'first.tscn': mixedSkinScene(12, true, 'first'),
      'last.tscn': mixedSkinScene(12, true, 'last'),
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
      indexed: true,
      rigid: true,
      rigid_short: true,
      outside: true,
      margin: true,
      restored: true,
      no_bounds: true,
      grown: true,
      custom: true,
      posed: true,
      bone_boxes: true,
      merged_range: true,
      rest: true,
      reposed: true,
      no_instance_buffer: true,
      unbound: true,
      first_posed: true,
      first_visible: false,
      last_posed: true,
      last_visible: true,
    });
  },
  2 * SPAWN_BACKSTOP_MS
);
