import { beforeAll, it } from 'vitest';
import { SPAWN_BACKSTOP_MS } from './run.mjs';
import { printedField, requireGodotVersion, runGodotScript } from '../godot-probes/godotRun.mjs';
import {
  checkRotations,
  modifierPoses,
  previewRotations,
} from '../../packages/textscene-core/src/nodes/3d/skeleton/shared/testing/modifierPoses';

const probe = `extends Node

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    for file in OS.get_cmdline_user_args():
        var scene = load("res://" + file).instantiate()
        var rig: Skeleton3D = scene.get_node("Skeleton3D")
        var modifiers = rig.find_children("*", "SkeletonModifier3D", false, false)
        if modifiers.is_empty():
            push_error(file + " has no skeleton modifier")
            get_tree().quit(1)
            return
        var modifier: SkeletonModifier3D = modifiers.back()
        # An inactive modifier emits no modification_processed. Influence is blended after that signal.
        var pose_ready = modifier.modification_processed
        if not modifier.active or modifier.influence != 1.0:
            pose_ready = rig.skeleton_updated
        pose_ready.connect(func():
            var rotations = {}
            for i in rig.get_bone_count():
                var q = rig.get_bone_pose_rotation(i)
                rotations[rig.get_bone_name(i)] = [q.x, q.y, q.z, q.w]
            print(file, " ", JSON.stringify(rotations, "", true, true))
        , CONNECT_ONE_SHOT)
        add_child(scene)
        await get_tree().process_frame
        await get_tree().process_frame
        scene.free()
    get_tree().quit()
`;

const cases = modifierPoses.map((sample, i) => ({ ...sample, file: `pose${i}.tscn` }));
// A failed launch gets one retry, each with its own process-group backstop.
const PROBE_TIMEOUT_MS = 2 * SPAWN_BACKSTOP_MS;
let stdout;
beforeAll(async () => {
  const files = Object.fromEntries(cases.map(({ file, source }) => [file, source]));
  stdout = await runGodotScript(probe, files, { arguments: ['--headless', '--', ...Object.keys(files)] });
  requireGodotVersion(printedField(stdout, 'VERSION '));
}, PROBE_TIMEOUT_MS);

it.each(cases)('$scene $variant on first pose update', (sample) => {
  const expected = JSON.parse(printedField(stdout, sample.file + ' '));
  checkRotations(sample, expected);
  checkRotations({ ...sample, expected }, previewRotations(sample.source));
});
