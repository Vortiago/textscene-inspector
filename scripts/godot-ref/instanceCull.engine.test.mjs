import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { SPAWN_BACKSTOP_MS } from './run.mjs';
import {
  FRAMES_BEFORE_READ,
  printedField,
  requireGodotVersion,
  runGodotScript,
} from '../godot-probes/godotRun.mjs';
import { boxCullEdits, hideSceneNode } from '../vscode/sceneText.mjs';

// Compare the full image inside Godot. This also catches an unexpected change to either label.
const probe = `extends Node

func picture(label):
    var scene = load("res://" + label + ".tscn").instantiate()
    add_child(scene)
    for i in ${FRAMES_BEFORE_READ}:
        await RenderingServer.frame_post_draw
    var pixels = get_viewport().get_texture().get_image().get_data()
    scene.free()
    return pixels

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    print("RENDERER ", RenderingServer.get_current_rendering_method())
    var camera = Camera3D.new()
    add_child(camera)
    camera.look_at_from_position(Vector3(4, 3, 8), Vector3.ZERO)
    var shown = await picture("visible")
    var hidden = await picture("hidden")
    var results = {}
    for label in OS.get_cmdline_user_args():
        var pixels = await picture(label)
        results[label] = [pixels == shown, pixels == hidden]
    print("STATES ", JSON.stringify(results))
    get_tree().quit()
`;

it(
  'matches the visible and hidden controls for the VS Code scene saves in Godot Forward+',
  async () => {
    const fixture = new URL('../../scenes/fixtures/unit-box-mesh.tscn', import.meta.url);
    const source = await readFile(fixture, 'utf8');
    const files = { 'visible.tscn': source, 'hidden.tscn': hideSceneNode(source, 'Box') };
    const edits = boxCullEdits(source, 'Box');
    const boxMesh = 'mesh = SubResource("BoxMesh_1")';
    expect(source).toContain(boxMesh);
    const range = 'visibility_range_end = 50.0';
    for (const [label, box, margin, visible, ...extra] of [
      ['point', '0.1, 0, 0, 0, 0, 0', 0, false],
      ['point-grown', '0.1, 0, 0, 0, 0, 0', 0.25, true],
      ['line', '0.1, 0, 0, 0, 0.2, 0', 0, true],
      ['cleared', '0, 0, 0, 0, 0, 0', 0, true],
      ['negative', '0.1, 0, 0, -1, -1, -1', 0, false],
      ['margin-cancels-size', '0.3, 0.3, 0.3, -1, -1, -1', 0.5, false],
      ['margin-restores-size', '0.3, 0.3, 0.3, -1, -1, -1', 0.51, true],
      ['point-ranged', '0.1, 0, 0, 0, 0, 0', 0, false, range],
      ['negative-size', '0, 0, 0, -1, 1, 1', 0, true, range],
      ['negative-size-partly-grown', '0, 0, 0, -1, 1, 1', 0.25, true, range],
      ['negative-size-grown', '0, 0, 0, -1, 1, 1', 1, true, range],
      ['negative-size-all-axes', '0, 0, 0, -1, -1, -1', 0.25, false, range],
    ]) {
      const properties = [boxMesh, ...extra, `custom_aabb = AABB(${box})`, `extra_cull_margin = ${margin}`];
      edits.push({ label, contents: source.replace(boxMesh, properties.join('\n')), visible });
    }
    for (const { label, contents } of edits) files[label + '.tscn'] = contents;
    const output = await runGodotScript(probe, files, {
      arguments: [
        '--rendering-method',
        'forward_plus',
        '--disable-vsync',
        '--',
        ...edits.map(({ label }) => label),
      ],
    });
    requireGodotVersion(printedField(output, 'VERSION '));
    expect(printedField(output, 'RENDERER ')).toBe('forward_plus');
    const states = JSON.parse(printedField(output, 'STATES '));
    for (const { label, visible } of edits) expect(states[label], label).toEqual([visible, !visible]);
  },
  2 * SPAWN_BACKSTOP_MS
);
