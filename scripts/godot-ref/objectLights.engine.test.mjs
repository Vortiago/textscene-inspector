import { Box3, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { PairingBounds } from '../../packages/textscene-core/src/godot/rendering/lights/objectLights';
import { printedField, requireGodotVersion, runGodotScript } from '../godot-probes/godotRun.mjs';
import { SPAWN_BACKSTOP_MS } from './run.mjs';

// At 1, the boxes touch. Rounding moves one end past 0.1, so those boxes overlap.
const corners = [];
for (const axis of [0, 1, 2]) {
  for (const [start, end] of [
    [-1, 1],
    [1, 2],
    [-1.1, 0.1],
    [0.1, 1],
    [0.10000003, 1],
    [0, 0],
  ]) {
    const min = [-1, -1, -1];
    const max = [1, 1, 1];
    min[axis] = start;
    max[axis] = end;
    corners.push([min, max]);
  }
}

const probe = `extends Node

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    var boxes: Array[AABB] = []
    for pair in ${JSON.stringify(corners)}:
        var low := Vector3(pair[0][0], pair[0][1], pair[0][2])
        var high := Vector3(pair[1][0], pair[1][1], pair[1][2])
        boxes.append(AABB(low, high - low))
    var result = []
    for a in boxes:
        var hits = []
        for b in boxes:
            hits.append(a.intersects(b))
        result.append(hits)
    print("HITS ", JSON.stringify(result))
    get_tree().quit()
`;

it(
  "matches Godot's box overlap checks on all three axes",
  async () => {
    const output = await runGodotScript(probe, {}, { arguments: ['--headless'] });
    requireGodotVersion(printedField(output, 'VERSION '));
    const boxes = corners.map(([min, max]) =>
      new PairingBounds().set(new Box3(new Vector3(...min), new Vector3(...max)))
    );
    expect(boxes.map((a) => boxes.map((b) => a.overlaps(b)))).toEqual(
      JSON.parse(printedField(output, 'HITS '))
    );
  },
  2 * SPAWN_BACKSTOP_MS
);
