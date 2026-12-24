import { expect, it } from 'vitest';
import {
  positionCases,
  positionGlb,
} from '../../packages/textscene-core/src/resources/formats/glb/testing/primitivePositions.testkit.ts';
import { printedField, requireGodotVersion, runGodotScript } from '../godot-probes/godotRun.mjs';
import { SPAWN_BACKSTOP_MS } from './run.mjs';

const probe = `extends Node

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    var states = {}
    for label in OS.get_cmdline_user_args():
        var status = GLTFDocument.new().append_from_file("res://" + label, GLTFState.new())
        states[label] = [status == OK, status == ERR_PARSE_ERROR]
    print("IMPORTS ", JSON.stringify(states))
    get_tree().quit()
`;

it(
  'rejects a whole glTF if one primitive lacks base positions, including a surface with blend shapes',
  async () => {
    const files = {};
    const states = {};
    for (const kind of positionCases) {
      for (const complete of [true, false]) {
        const file = kind + (complete ? '-complete.glb' : '-missing.glb');
        files[file] = new Uint8Array(positionGlb(kind, complete));
        states[file] = [complete, !complete];
      }
    }
    const output = await runGodotScript(probe, files, { arguments: ['--', ...Object.keys(files)] });
    requireGodotVersion(printedField(output, 'VERSION '));
    expect(JSON.parse(printedField(output, 'IMPORTS '))).toEqual(states);
  },
  2 * SPAWN_BACKSTOP_MS
);
