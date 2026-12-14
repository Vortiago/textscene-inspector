import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { SPAWN_BACKSTOP_MS } from './run.mjs';
import { printedField, requireGodotVersion, runGodotScript } from '../godot-probes/godotRun.mjs';
import { componentSnapshots } from '../../packages/textscene-core/src/scene/variant';
import { VARIANT_TYPE as T } from '../../packages/textscene-core/src/godot/variant/variantType';
import {
  cursorCameraPosition,
  freelookCursor,
  freelookMoveCursor,
  panCursor,
} from '../../packages/textscene-core/src/r3f/editorView/godotEditorCursor';

// Default navigation in Node3DEditorViewport::to_camera_transform, _nav_pan, _nav_look and _update_freelook.
const probe = `extends Node

func vector(v):
    return Vector3(v[0], v[1], v[2])

func _ready():
    print("VERSION ", Engine.get_version_info().string)
    var poses = JSON.parse_string(FileAccess.get_file_as_string("res://poses.json"))
    var failures = []
    for i in poses.size():
        var p = poses[i]
        var basis = Basis(Vector3.UP, -p.yRot) * Basis(Vector3.RIGHT, -p.xRot)
        var focus = vector(p.target)
        var eye = Transform3D(basis, focus).translated_local(Vector3.BACK * p.distance)
        if not eye.origin.is_equal_approx(vector(p.eye)):
            failures.append([i, "eye"])
        var pan = Vector3(-p.dx, p.dy, 0) / 150.0 * (p.distance / 4.0)
        if not (focus + basis * pan).is_equal_approx(vector(p.pan)):
            failures.append([i, "pan"])
        var pitch = clampf(p.xRot + deg_to_rad(0.25) * p.dy, -1.57, 1.57)
        var yaw = p.yRot + deg_to_rad(0.25) * p.dx
        var rotated = Basis(Vector3.UP, -yaw) * Basis(Vector3.RIGHT, -pitch)
        if not (eye.origin - rotated.z * p.distance).is_equal_approx(vector(p.look)):
            failures.append([i, "look"])
        for mask in p.flight.size():
            var motion = Vector3.ZERO
            if mask & 1: motion -= basis.x
            if mask & 2: motion += basis.x
            if mask & 4: motion -= basis.z
            if mask & 8: motion += basis.z
            if mask & 16: motion += basis.y
            if mask & 32: motion -= basis.y
            var speed = 5.0
            if mask & 64: speed *= 3.0
            if mask & 128: speed *= 0.333333
            if not (focus + motion * speed * 0.016).is_equal_approx(vector(p.flight[mask])):
                failures.append([i, "flight", mask])
        var x = basis.x
        var y = basis.y
        var z = basis.z
        var at = eye.origin
        var numbers = [x.x,y.x,z.x,x.y,y.y,z.y,x.z,y.z,z.z,at.x,at.y,at.z]
        print("POSE ", i, " ", JSON.stringify([numbers, var_to_str(eye)], "", true, true))
    print("FAILURES ", JSON.stringify(failures))
    get_tree().quit()
`;

const actions = ['left', 'right', 'forward', 'back', 'up', 'down', 'sprint', 'slow'];

function pose([xRot, yRot, distance, dx, dy]) {
  const cursor = { xRot, yRot, distance, target: new Vector3(1.25, -3.5, 0.625) };
  const flight = Array.from({ length: 1 << actions.length }, (_, mask) => {
    const keys = Object.fromEntries(actions.map((key, index) => [key, Boolean(mask & (1 << index))]));
    return freelookMoveCursor(cursor, keys, 5, 0.016).target.toArray();
  });
  return {
    xRot,
    yRot,
    distance,
    dx,
    dy,
    flight,
    target: cursor.target.toArray(),
    eye: cursorCameraPosition(cursor).toArray(),
    pan: panCursor(cursor, dx, dy).target.toArray(),
    look: freelookCursor(cursor, dx, dy).target.toArray(),
  };
}

it(
  'matches Godot camera motion and retains the exact text of each Godot transform',
  async () => {
    const poses = [
      [0, 0, 4, 37, -25],
      [-0.42, 1.75, 8, -12, 3],
      [1.1, -4.8, 2.5, 17, 26],
      [Math.PI / 2, 0, 0.5, 0, 60],
      [-Math.PI / 2, Math.PI, 5, 25, -60],
    ].map(pose);
    const stdout = await runGodotScript(
      probe,
      { 'poses.json': JSON.stringify(poses) },
      { arguments: ['--headless'] }
    );
    requireGodotVersion(printedField(stdout, 'VERSION '));
    expect(JSON.parse(printedField(stdout, 'FAILURES '))).toEqual([]);
    const capture = componentSnapshots(T.TRANSFORM3D);
    const snapshots = poses.map((_, i) => {
      const [numbers, text] = JSON.parse(printedField(stdout, `POSE ${i} `));
      return { saved: capture(numbers.map(Math.fround)), text };
    });
    for (const { saved, text } of snapshots) expect(saved.text).toBe(text);
  },
  2 * SPAWN_BACKSTOP_MS
);
