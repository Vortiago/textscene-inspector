import { beforeAll, it } from 'vitest';
import { printedField, requireGodotVersion, runGodotScript } from '../godot-probes/godotRun.mjs';
import {
  checkRotations,
  modifierPoses,
} from '../../packages/textscene-core/src/nodes/3d/skeleton/shared/testing/modifierPoses';

const probe = `extends Node

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    for file in OS.get_cmdline_user_args():
        var scene = load("res://" + file).instantiate()
        var rig: Skeleton3D = scene.get_node("Skeleton3D")
        var modifier: SkeletonModifier3D = rig.get_child(0)
        modifier.modification_processed.connect(func():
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
let stdout;
beforeAll(async () => {
  const files = Object.fromEntries(cases.map(({ file, source }) => [file, source]));
  stdout = await runGodotScript(probe, files, { arguments: ['--headless', '--', ...Object.keys(files)] });
  requireGodotVersion(printedField(stdout, 'VERSION '));
}, 30000);

it.each(cases)('$scene $variant at modification_processed', (sample) => {
  checkRotations(sample, JSON.parse(printedField(stdout, sample.file + ' ')));
});
