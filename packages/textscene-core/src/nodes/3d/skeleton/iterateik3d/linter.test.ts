/**
 * The IterateIK3D target-node rule (`iterateik3d-setting-missing-target-node`), iterate_ik_3d.cpp:162,
 * driven through `Linter`, which registers nothing itself, so only this rule and the
 * `linterParser.js` modules a scene needs are live, not the whole barrel.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { Linter } from '../../../../linter/Linter';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { reportsOf } from '../../../../linter/testing/tierLists';
import './linter';
import './linterParser';
import '../ccdik3d/linterParser';
import '../fabrik3d/linterParser';
import '../jacobianik3d/linterParser';

const RULE = 'iterateik3d-setting-missing-target-node';

/** A node of `type`, under a Skeleton3D (SkeletonModifier3D's own placement rule). */
function scene(type: string, properties: string): string {
  return `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Target" type="Node3D" parent="."]

[node name="Skeleton3D" type="Skeleton3D" parent="."]

[node name="My${type}" type="${type}" parent="Skeleton3D"]
${properties}`;
}

// Every concrete IterateIK3D descendant this repo registers. None overrides
// get_configuration_warnings, so iterate_ik_3d.cpp:162 reaches each through virtual dispatch.
const REACHED_TYPES = ['CCDIK3D', 'FABRIK3D', 'JacobianIK3D'];

describe('IterateIK3D target-node rule', () => {
  let linter: Linter;

  beforeEach(() => {
    linter = new Linter();
  });

  it('stays clean on a bare node, whose settings array is empty', () => {
    expect(reportsOf(linter.lint(scene('CCDIK3D', '')), RULE, 'warning')).toEqual([]);
    expect(reportsOf(linter.lint(scene('CCDIK3D', 'setting_count = 0\n')), RULE, 'warning')).toEqual([]);
  });

  for (const type of REACHED_TYPES) {
    it(`warns on ${type} when a setting has no target_node key at all`, () => {
      const content = scene(type, 'setting_count = 1\nsettings/0/max_iterations = 5\n');
      const warnings = reportsOf(linter.lint(content), RULE, 'warning');
      expect(warnings).toHaveLength(1);
      expect(warnings[0]!.message).toContain('setting(s) 0');
    });
  }

  it('warns on an explicitly empty NodePath, the same unset value as absence', () => {
    const content = scene('FABRIK3D', 'setting_count = 1\nsettings/0/target_node = NodePath("")\n');
    expect(reportsOf(linter.lint(content), RULE, 'warning')).toHaveLength(1);
  });

  it('accepts a setting whose target_node resolves', () => {
    const content = scene(
      'FABRIK3D',
      'setting_count = 1\nsettings/0/target_node = NodePath("../../Target")\n'
    );
    expect(reportsOf(linter.lint(content), RULE, 'warning')).toEqual([]);
  });

  it('names every setting missing a target, not just the first', () => {
    const content = scene(
      'FABRIK3D',
      'setting_count = 3\nsettings/1/target_node = NodePath("../../Target")\n'
    );
    const warnings = reportsOf(linter.lint(content), RULE, 'warning');
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.message).toContain('0, 2');
  });

  it('allocates nothing for a count it cannot read, leaving that to the validator', () => {
    expect(reportsOf(linter.lint(scene('CCDIK3D', 'setting_count = -2\n')), RULE, 'warning')).toEqual([]);
    expect(reportsOf(linter.lint(scene('CCDIK3D', 'setting_count = many\n')), RULE, 'warning')).toEqual([]);
  });

  it('leaves other SkeletonModifier3D types alone', () => {
    const content = `[gd_scene format=3]

[node name="Root" type="Node3D"]

[node name="Skeleton3D" type="Skeleton3D" parent="."]

[node name="MySkeletonModifier3D" type="SkeletonModifier3D" parent="Skeleton3D"]
`;
    expect(reportsOf(linter.lint(content), RULE, 'warning')).toEqual([]);
  });

  it('leaves the committed CCDIK3D fixture clean (no settings at all)', () => {
    expect(reportsOf(linter.lint(readFixture('unit-ccdik-3d.tscn')), RULE, 'warning')).toEqual([]);
  });
});

describe('IterateIK3D index grammar', () => {
  it('credits a target written under a non-numeric index, which _set resolves', () => {
    // `_set` reads the index with a bare `path.get_slicec('/', 1).to_int()` and no validity gate
    // (iterate_ik_3d.cpp:37), and `to_int` skips a character it cannot use (ustring.cpp:2280-2293),
    // so `settings/x0/target_node` sets setting 0's target.
    const content = scene(
      'CCDIK3D',
      'setting_count = 1\nsettings/x0/target_node = NodePath("../../Target")\n'
    );
    expect(reportsOf(new Linter().lint(content), RULE, 'warning')).toEqual([]);
  });

  it('credits a target written with a tail, which _set ignores', () => {
    // `what = path.get_slicec('/', 2)` (iterate_ik_3d.cpp:38) is `target_node`, so
    // set_target_node runs on `settings/0/target_node/extra`.
    const content = scene(
      'CCDIK3D',
      'setting_count = 1\nsettings/0/target_node/extra = NodePath("../../Target")\n'
    );
    expect(reportsOf(new Linter().lint(content), RULE, 'warning')).toEqual([]);
  });
});

describe('IterateIK3D joints against joint_count', () => {
  const JOINT_RULE = 'iterateik3d-joint-index-out-of-range';
  const joints = (type: string, properties: string) =>
    reportsOf(new Linter().lint(scene(type, `setting_count = 1\n${properties}`)), JOINT_RULE, 'error');

  // Godot 4.6.3 keeps the class default for each write that these tests report.
  it.each(REACHED_TYPES)('errors on a %s joint above the joint_count that sizes its array', (type) => {
    const [found] = joints(type, 'settings/0/joints/0/rotation_axis = 1\nsettings/0/joint_count = 2\n');
    expect(found?.message).toContain('joint(s) 0/0 (setting/joint) stand above the joint_count');
  });

  it('errors on a joint past its joint_count', () => {
    const [found] = joints(
      'CCDIK3D',
      'settings/0/joint_count = 1\nsettings/0/joints/1/limitation/right_axis = 2\n'
    );
    expect(found?.message).toContain('joint(s) 0/1 (setting/joint) stand past their own joint_count');
  });

  it('takes a joint below the joint_count that holds it', () => {
    const properties = 'settings/0/joint_count = 2\nsettings/0/joints/1/rotation_axis = 1\n';
    expect(joints('CCDIK3D', properties)).toEqual([]);
  });

  // Godot 4.6.3 loads each of these files with joint_count 0 and the class default for the joint.
  describe.each(REACHED_TYPES)('on a %s with a bone below the joints', (type) => {
    const JOINT = 'settings/0/joint_count = 3\nsettings/0/joints/1/rotation_axis = 1\n';

    it.each([
      ['root_bone', 'settings/0/end_bone = 2\n', 'settings/0/root_bone = 0\n'],
      ['end_bone', 'settings/0/root_bone = 0\n', 'settings/0/end_bone = 2\n'],
    ])('errors on the joint above %s', (_bone, above, below) => {
      const content = scene(type, `setting_count = 1\n${above}${JOINT}${below}`);
      const [found] = reportsOf(new Linter().lint(content), 'iterateik3d-joints-emptied', 'error');
      expect(found?.message).toContain(
        'joint(s) 0/1 (setting/joint) stand in an array that a root_bone or end_bone'
      );
    });

    it('takes the order that Godot writes, and a bone name below the joints', () => {
      const bones = 'settings/0/root_bone = 0\nsettings/0/end_bone = 2\n';
      const content = scene(type, `setting_count = 1\n${bones}${JOINT}settings/0/root_bone_name = "A"\n`);
      expect(reportsOf(new Linter().lint(content), 'iterateik3d-joints-emptied', 'error')).toEqual([]);
    });
  });

  it('leaves the derived bone of a joint to the validator that refuses it', () => {
    expect(joints('CCDIK3D', 'settings/0/joints/0/bone = 1\n')).toEqual([]);
  });
});
