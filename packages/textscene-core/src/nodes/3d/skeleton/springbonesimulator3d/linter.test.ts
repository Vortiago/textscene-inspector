/**
 * Tests for SpringBoneSimulator3D's semantic linter rules. linterParser.test.ts asserts the format
 * checks through `validatorRegistry`. Uses `Linter` directly (through testkit), not the
 * `linter/index.ts` barrel, which imports every slice. This file owns the fixture's rule
 * cleanliness: `expectFixtureClean` runs `StrictTscnParser`, which never reaches a rule.
 */

import { describe, it, expect } from 'vitest';
import {
  node,
  scene,
  expectClean,
  expectDiagnostic,
  expectNoDiagnostic,
  lint,
} from '../../../../linter/testing/testkit';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import './linterParser';
import './linter';

/** One shared-mode chain whose leaves are all mutually consistent. */
const SHARED_SETTING = {
  setting_count: 1,
  'settings/0/root_bone_name': '"Bone0"',
  'settings/0/root_bone': 0,
  'settings/0/end_bone_name': '"Bone3"',
  'settings/0/end_bone': 3,
  'settings/0/individual_config': false,
  'settings/0/rotation_axis': 3,
  'settings/0/radius/value': 0.02,
  'settings/0/radius/damping_curve': 'null',
  'settings/0/stiffness/value': 1.0,
  'settings/0/drag/value': 0.4,
  'settings/0/gravity/value': 0.0,
  'settings/0/gravity/direction': 'Vector3(0, -1, 0)',
  'settings/0/joints/0/bone_name': '"Bone0"',
  'settings/0/joints/0/bone': 0,
};

/** The same chain in individual mode, with the per-joint block instead. */
const INDIVIDUAL_SETTING = {
  setting_count: 1,
  'settings/0/root_bone_name': '"Bone0"',
  'settings/0/individual_config': true,
  'settings/0/joint_count': 1,
  'settings/0/joints/0/rotation_axis': 3,
  'settings/0/joints/0/radius': 0.1,
  'settings/0/joints/0/stiffness': 1.0,
  'settings/0/joints/0/drag': 0.0,
  'settings/0/joints/0/gravity': 0.0,
  'settings/0/joints/0/gravity_direction': 'Vector3(0, -1, 0)',
};

describe('SpringBoneSimulator3D semantic rules', () => {
  describe('setting index against setting_count', () => {
    it('reports when a settings/<i>/… index is >= setting_count', () => {
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/1/individual_config': false,
          })
        ),
        {
          ruleName: 'springbonesimulator3d-setting-index-out-of-range',
          severity: 'error',
          nodeType: 'SpringBoneSimulator3D',
          contains: ['1', 'length 1 that setting_count sets', 'spring_bone_simulator_3d.cpp:44'],
        }
      );
    });

    it('reports when setting_count is absent, since settings starts empty', () => {
      expectDiagnostic(scene(node('SpringBoneSimulator3D', { 'settings/0/individual_config': false })), {
        ruleName: 'springbonesimulator3d-setting-index-out-of-range',
        severity: 'error',
      });
    });

    it('reaches a five-segment joints key with the index check too', () => {
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/4/joints/0/radius': 0.1,
          })
        ),
        { ruleName: 'springbonesimulator3d-setting-index-out-of-range', contains: ['4'] }
      );
    });

    it('leaves a negative index to the validator rather than warning twice', () => {
      // The strict parser already errors on it (spring_bone_simulator_3d.cpp:44);
      // a second diagnostic for one defect is noise.
      expectNoDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/-1/individual_config': false,
          })
        ),
        { ruleName: 'springbonesimulator3d-setting-index-out-of-range' }
      );
    });

    // `_set` refuses the setting at spring_bone_simulator_3d.cpp:44, before `set_collision_path`
    // could return at :1150, so the collision-list claim would name a setter the write never
    // reaches. The `int` keeps the low 32 bits of `4294967297`, setting 1.
    it('reports a collision on an out-of-range setting once, as out of range', () => {
      const found = lint(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/4294967297/collisions/0': 'NodePath("../Collision")',
          })
        )
      ).filter((d) => d.ruleName.startsWith('springbonesimulator3d-'));
      expect(found.map((d) => d.ruleName)).toEqual(['springbonesimulator3d-setting-index-out-of-range']);
      expect(found[0]!.message).toContain('index(es) 4294967297 (stored as 1) fall outside');
    });
  });

  describe('the two config modes', () => {
    it('reports when the shared block is set while individual_config is true', () => {
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            ...INDIVIDUAL_SETTING,
            'settings/0/stiffness/value': 2.5,
          })
        ),
        {
          ruleName: 'springbonesimulator3d-shared-config-ignored',
          severity: 'error',
          nodeType: 'SpringBoneSimulator3D',
          contains: ['spring_bone_simulator_3d.cpp:644'],
        }
      );
    });

    it.each([
      ['rotation_axis', '1'],
      ['radius/value', '0.5'],
      ['stiffness/value', '2.5'],
      ['drag/value', '0.7'],
      ['gravity/value', '3.0'],
      ['gravity/direction', 'Vector3(1, 0, 0)'],
    ])('takes %s above individual_config, where Godot 4.6.3 stores it', (leaf, value) => {
      const properties = {
        setting_count: 1,
        [`settings/0/${leaf}`]: value,
        'settings/0/individual_config': true,
      };
      expectNoDiagnostic(scene(node('SpringBoneSimulator3D', properties)), {
        ruleName: 'springbonesimulator3d-shared-config-ignored',
      });
    });

    it('reaches the damping curve beside the value, as the engine test does', () => {
      // `_validate_dynamic_prop` matches on the segment below the index, so
      // `radius/damping_curve` is hidden with `radius/value`.
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            ...INDIVIDUAL_SETTING,
            'settings/0/radius/damping_curve': 'null',
          })
        ),
        { ruleName: 'springbonesimulator3d-shared-config-ignored' }
      );
    });

    it('reports when a joint is tuned while individual_config is false', () => {
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            ...SHARED_SETTING,
            'settings/0/joints/0/stiffness': 2.5,
          })
        ),
        {
          ruleName: 'springbonesimulator3d-joint-config-ignored',
          severity: 'error',
          contains: ['spring_bone_simulator_3d.cpp:914'],
        }
      );
    });

    it.each([
      ['rotation_axis', '1'],
      ['radius', '0.5'],
      ['stiffness', '2.5'],
      ['drag', '0.7'],
      ['gravity', '3.0'],
      ['gravity_direction', 'Vector3(1, 0, 0)'],
    ])('errors on a joint %s above individual_config, which Godot 4.6.3 drops', (leaf, value) => {
      const properties = {
        setting_count: 1,
        'settings/0/joint_count': 1,
        [`settings/0/joints/0/${leaf}`]: value,
        'settings/0/individual_config': true,
      };
      expectDiagnostic(scene(node('SpringBoneSimulator3D', properties)), {
        ruleName: 'springbonesimulator3d-joint-config-ignored',
        severity: 'error',
        contains: ['setting(s) 0 tune', 'on lines where individual_config is false'],
      });
    });

    it('exempts joints/<j>/bone and bone_name, which Godot writes in that mode', () => {
      expectNoDiagnostic(scene(node('SpringBoneSimulator3D', SHARED_SETTING)), {
        ruleName: 'springbonesimulator3d-joint-config-ignored',
      });
    });

    it('treats an absent individual_config as false, its C++ default', () => {
      // spring_bone_simulator_3d.h:130. So a bare shared block is fine and a
      // bare joint tunable is not.
      expectNoDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/stiffness/value': 2.5,
          })
        ),
        { ruleName: 'springbonesimulator3d-shared-config-ignored' }
      );
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/joints/0/stiffness': 2.5,
          })
        ),
        { ruleName: 'springbonesimulator3d-joint-config-ignored' }
      );
    });

    it('matches each block against its OWN sibling, not the first setting', () => {
      const diagnostic = expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 2,
            'settings/0/individual_config': false,
            'settings/0/stiffness/value': 2.5,
            'settings/1/individual_config': true,
            'settings/1/stiffness/value': 2.5,
          })
        ),
        { ruleName: 'springbonesimulator3d-shared-config-ignored' }
      );
      expect(diagnostic.message).toContain('setting(s) 1 ');
    });
  });

  describe('the two collision lists', () => {
    it('reports on an explicit list while enable_all_child_collisions is true', () => {
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/enable_all_child_collisions': true,
            'settings/0/collision_count': 1,
            'settings/0/collisions/0': 'NodePath("Sphere")',
          })
        ),
        {
          ruleName: 'springbonesimulator3d-collision-list-ignored',
          severity: 'error',
          contains: ['spring_bone_simulator_3d.cpp:1150, :1181'],
        }
      );
    });

    it('warns on the same list when the flag is absent, since it defaults to true', () => {
      // spring_bone_simulator_3d.h:145.
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/collisions/0': 'NodePath("Sphere")',
          })
        ),
        { ruleName: 'springbonesimulator3d-collision-list-ignored' }
      );
    });

    it.each([
      ['settings/0/collision_count', '1'],
      ['settings/0/collisions/0', 'NodePath("Sphere")'],
    ])('errors on %s above the line that turns the flag off, which Godot 4.6.3 drops', (key, value) => {
      const properties = {
        setting_count: 1,
        [key]: value,
        'settings/0/enable_all_child_collisions': false,
      };
      expectDiagnostic(scene(node('SpringBoneSimulator3D', properties)), {
        ruleName: 'springbonesimulator3d-collision-list-ignored',
        severity: 'error',
        contains: ['setting(s) 0 carry', 'on lines where enable_all_child_collisions is true'],
      });
    });

    it('warns on an exclude list while the flag is false', () => {
      expectDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/enable_all_child_collisions': false,
            'settings/0/exclude_collision_count': 1,
            'settings/0/exclude_collisions/0': 'NodePath("Sphere")',
          })
        ),
        {
          ruleName: 'springbonesimulator3d-collision-list-ignored',
          contains: ['spring_bone_simulator_3d.cpp:1094, :1125'],
        }
      );
    });

    it('takes an exclude list above the line that turns the flag off, where Godot 4.6.3 stores it', () => {
      const properties = {
        setting_count: 1,
        'settings/0/exclude_collision_count': 1,
        'settings/0/exclude_collisions/0': 'NodePath("Sphere")',
        'settings/0/enable_all_child_collisions': false,
      };
      expectClean(scene(node('SpringBoneSimulator3D', properties)));
    });

    it('stays quiet on whichever list the flag makes live', () => {
      expectNoDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/enable_all_child_collisions': false,
            'settings/0/collision_count': 1,
            'settings/0/collisions/0': 'NodePath("Sphere")',
          })
        ),
        { ruleName: 'springbonesimulator3d-collision-list-ignored' }
      );
      expectNoDiagnostic(
        scene(
          node('SpringBoneSimulator3D', {
            setting_count: 1,
            'settings/0/exclude_collision_count': 1,
            'settings/0/exclude_collisions/0': 'NodePath("Sphere")',
          })
        ),
        { ruleName: 'springbonesimulator3d-collision-list-ignored' }
      );
    });
  });

  it('stays clean with setting_count set and no settings/<i>/… keys at all', () => {
    expectClean(scene(node('SpringBoneSimulator3D', { setting_count: 0 })));
  });

  it('stays clean on a self-consistent chain in either mode', () => {
    expectClean(scene(node('SpringBoneSimulator3D', SHARED_SETTING)));
    expectClean(scene(node('SpringBoneSimulator3D', INDIVIDUAL_SETTING)));
  });

  it('leaves the committed fixture free of rule diagnostics', () => {
    // `expectFixtureClean` runs StrictTscnParser only, so the fixture's
    // rule-cleanliness has to be asserted here or nowhere.
    const diagnostics = lint(readFixture('unit-spring-bone-simulator-3d.tscn'));
    expect(diagnostics).toEqual([]);
  });
});

describe('SpringBoneSimulator3D key tails', () => {
  // Every branch of `_set` reads a fixed slice, `get_slicec('/', n)`, and never looks past it
  // (spring_bone_simulator_3d.cpp:42-150). A tail below that slice reaches the same setter, so
  // the same mode gate drops it.
  it('reports a joint tunable carrying a tail while individual_config is false', () => {
    // `prop = path.get_slicec('/', 4)` (:123) is `radius`, so set_joint_radius runs and returns.
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          ...SHARED_SETTING,
          'settings/0/joints/0/radius/extra': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-joint-config-ignored' }
    );
  });

  it('reads individual_config through a tail, as set_individual_config does', () => {
    // `what` is `individual_config` (:73), so the setting is individual and the shared
    // radius beside it is dropped.
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          setting_count: 1,
          'settings/0/individual_config/extra': true,
          'settings/0/radius/value': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-shared-config-ignored' }
    );
  });

  it('leaves a shared-block key the radius branch refuses to the validator', () => {
    // `opt` is `extra`, neither `value` nor `damping_curve`, so `_set` returns false (:85)
    // before any mode gate: the key is unknown, not ignored for its mode.
    expectNoDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          ...INDIVIDUAL_SETTING,
          'settings/0/radius/extra': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-shared-config-ignored' }
    );
  });

  it('reports a shared-block value carrying a tail while individual_config is true', () => {
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          ...INDIVIDUAL_SETTING,
          'settings/0/radius/value/extra': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-shared-config-ignored' }
    );
  });

  it.each([
    'settings/0/collisions/0/extra',
    'settings/0/collision_count/extra',
    // No index segment: `get_slicec('/', 3)` is empty, and `"".to_int()` is collision 0 (:149).
    'settings/0/collisions',
    'settings/0/collisions/',
  ])('reports %s while enable_all_child_collisions is true', (key) => {
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          setting_count: 1,
          'settings/0/enable_all_child_collisions': true,
          [key]: key.includes('count') ? 1 : 'NodePath("Sphere")',
        })
      ),
      { ruleName: 'springbonesimulator3d-collision-list-ignored', contains: [':1150, :1181'] }
    );
  });

  it.each([
    'settings/0/exclude_collisions/0/extra',
    'settings/0/exclude_collision_count/extra',
    'settings/0/exclude_collisions',
  ])('reports %s while enable_all_child_collisions is false', (key) => {
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          setting_count: 1,
          'settings/0/enable_all_child_collisions/extra': false,
          [key]: key.includes('count') ? 1 : 'NodePath("Sphere")',
        })
      ),
      { ruleName: 'springbonesimulator3d-collision-list-ignored', contains: [':1094, :1125'] }
    );
  });
});

describe('SpringBoneSimulator3D empty setting index', () => {
  it('reads individual_config under an empty index as setting 0, as "".to_int() does', () => {
    // `get_slicec('/', 1).to_int()` (:42) of an empty segment is 0 (ustring.cpp:2304-2305), so the
    // setting is individual and the shared radius beside it is dropped (:644).
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          setting_count: 1,
          'settings//individual_config': true,
          'settings/0/radius/value': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-shared-config-ignored' }
    );
  });

  it('counts an empty index against setting_count as setting 0', () => {
    expectDiagnostic(scene(node('SpringBoneSimulator3D', { 'settings//individual_config': false })), {
      ruleName: 'springbonesimulator3d-setting-index-out-of-range',
    });
  });
});

describe('SpringBoneSimulator3D index grammar', () => {
  it('reads individual_config from the setting the engine resolves, not the index text', () => {
    // `_set` reads the index with a bare `path.get_slicec('/', 1).to_int()`
    // (spring_bone_simulator_3d.cpp:42), so `settings/00/…` and `settings/0/…` are one setting. The
    // shared radius below is written while that setting is individual, and `set_radius` returns
    // before assigning (:644).
    expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          setting_count: 1,
          'settings/0/individual_config': true,
          'settings/00/radius/value': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-shared-config-ignored', severity: 'error' }
    );
  });

  it('names the index of each ignored key as the file writes it', () => {
    const diagnostic = expectDiagnostic(
      scene(
        node('SpringBoneSimulator3D', {
          setting_count: 1,
          'settings/0/individual_config': true,
          'settings/00/radius/value': 0.5,
        })
      ),
      { ruleName: 'springbonesimulator3d-shared-config-ignored' }
    );
    expect(diagnostic.message).toContain('setting(s) 00 carry the shared');
  });
});

// Godot 4.6.3 keeps the class default for each write that these tests report.
describe('SpringBoneSimulator3D nested arrays against their own counts', () => {
  const nestedErrors = (properties: Record<string, string | number | boolean>) =>
    lint(scene(node('SpringBoneSimulator3D', { setting_count: 1, ...properties })))
      .filter(({ ruleName }) => /-(joint|collision)-index-out-of-range$/.test(ruleName))
      .map(({ ruleName, message }) => `${ruleName}: ${message}`);
  const INDIVIDUAL = { 'settings/0/individual_config': true };
  const LISTED = { 'settings/0/enable_all_child_collisions': false };

  const COLLISION_LINES = {
    all: (value: string) => `settings/0/enable_all_child_collisions = ${value}`,
    count: (value: string) => `settings/0/collision_count = ${value}`,
    path: (value: string) => `settings/0/collisions/0 = NodePath("${value}")`,
  };
  /** A scene that writes each line of setting 0, such as `count 1`, in this order. */
  function simulator(...lines: string[]): string {
    const body = lines.map((line) => {
      const [name, value] = line.split(' ') as [keyof typeof COLLISION_LINES, string];
      return COLLISION_LINES[name](value);
    });
    return [
      '[gd_scene format=3]',
      '',
      '[node name="N" type="SpringBoneSimulator3D"]',
      'setting_count = 1',
      ...body,
    ].join('\n');
  }

  it('errors on a joint past its joint_count, and above it', () => {
    const count = { 'settings/0/joint_count': 1 };
    expect(nestedErrors({ ...INDIVIDUAL, ...count, 'settings/0/joints/1/radius': 0.5 })).toEqual([
      expect.stringMatching(/^springbonesimulator3d-joint-index.* 0\/1 .* past their own joint_count/),
    ]);
    expect(nestedErrors({ ...INDIVIDUAL, 'settings/0/joints/0/radius': 0.5, ...count })).toEqual([
      expect.stringMatching(/^springbonesimulator3d-joint-index.* 0\/0 .* above the joint_count/),
    ]);
  });

  it('errors on a collision past its collision_count, and above it', () => {
    const count = { 'settings/0/collision_count': 1 };
    const path = 'NodePath("Sphere")';
    expect(nestedErrors({ ...LISTED, ...count, 'settings/0/collisions/1': path })).toEqual([
      expect.stringMatching(
        /^springbonesimulator3d-collision-index.* 0\/1 .* past their own collision_count/
      ),
    ]);
    expect(nestedErrors({ ...LISTED, 'settings/0/collisions/0': path, ...count })).toEqual([
      expect.stringMatching(/^springbonesimulator3d-collision-index.* 0\/0 .* above the collision_count/),
    ]);
  });

  it('errors on an excluded collision past its exclude_collision_count, and above it', () => {
    const count = { 'settings/0/exclude_collision_count': 1 };
    const path = 'NodePath("Sphere")';
    expect(nestedErrors({ ...count, 'settings/0/exclude_collisions/1': path })).toHaveLength(1);
    expect(nestedErrors({ 'settings/0/exclude_collisions/0': path, ...count })).toHaveLength(1);
  });

  it('errors on an excluded collision past its count, above the line that turns the flag off', () => {
    const properties = {
      'settings/0/exclude_collision_count': 1,
      'settings/0/exclude_collisions/1': 'NodePath("Sphere")',
      ...LISTED,
    };
    expect(nestedErrors(properties)).toEqual([
      expect.stringMatching(/^springbonesimulator3d-collision-index.* 0\/1 .* past their own exclude_/),
    ]);
  });

  it('takes each write below the count that holds it', () => {
    const properties = {
      ...INDIVIDUAL,
      ...LISTED,
      'settings/0/joint_count': 1,
      'settings/0/joints/0/radius': 0.5,
      'settings/0/collision_count': 1,
      'settings/0/collisions/0': 'NodePath("Sphere")',
    };
    expect(nestedErrors(properties)).toEqual([]);
  });

  // Godot 4.6.3 loads each of these files with joint_count 0.
  it.each([
    ['root_bone', { 'settings/0/end_bone': 2 }, { 'settings/0/root_bone': 0 }],
    ['end_bone', { 'settings/0/root_bone': 0 }, { 'settings/0/end_bone': 2 }],
  ])('errors on a joint above %s, whose setter empties the joints', (_bone, above, below) => {
    const joint = { 'settings/0/joint_count': 3, 'settings/0/joints/1/radius': 0.5 };
    expectDiagnostic(
      scene(node('SpringBoneSimulator3D', { setting_count: 1, ...INDIVIDUAL, ...above, ...joint, ...below })),
      {
        ruleName: 'springbonesimulator3d-joints-emptied',
        severity: 'error',
        contains: ['joint(s) 0/1 (setting/joint)', 'spring_bone_simulator_3d.cpp:1526-1527'],
      }
    );
  });

  // spring_bone_simulator_3d.cpp:372-378, :795, :1029
  /** A save of Godot omits the shared axis that a load needs, so a report would name a file it wrote. */
  it('takes the rotation_axis_vector of a joint, which a save of Godot writes and its load drops', () => {
    const joint = {
      'settings/0/joint_count': 3,
      'settings/0/joints/0/rotation_axis': 4,
      'settings/0/joints/0/rotation_axis_vector': 'Vector3(0, 0, 1)',
    };
    expectClean(scene(node('SpringBoneSimulator3D', { setting_count: 1, ...INDIVIDUAL, ...joint })));
  });

  it('leaves a collision whose count the mode drops to the report on the mode', () => {
    const properties = {
      'settings/0/collision_count': 1,
      ...LISTED,
      'settings/0/collisions/0': 'NodePath("A")',
    };
    expect(nestedErrors(properties)).toEqual([]);
  });

  // Godot 4.6.3 keeps the collision.
  it('takes a collision above a second count that the mode drops', () => {
    const content = simulator('all false', 'count 1', 'path A', 'all true', 'count 0');
    expect(lint(content).map(({ ruleName }) => ruleName)).toEqual([
      'springbonesimulator3d-collision-list-ignored',
    ]);
  });

  it('leaves a collision above a count that the mode drops to the report on the mode', () => {
    const content = simulator('all false', 'path A', 'all true', 'count 1');
    expect(lint(content).map(({ ruleName }) => ruleName)).toEqual([
      'springbonesimulator3d-collision-list-ignored',
    ]);
  });

  it.each([
    [
      'leaves a collision past its count to the report on a larger count that the mode drops',
      ['count 1', 'all true', 'count 3', 'all false'],
      ['springbonesimulator3d-collision-list-ignored'],
    ],
    [
      'errors on a collision past the second of two counts that the mode drops',
      ['all true', 'count 3', 'count 1', 'all false'],
      ['springbonesimulator3d-collision-list-ignored', 'springbonesimulator3d-collision-index-out-of-range'],
    ],
    [
      'leaves a collision to the report on a count that the mode drops, over a negative one below it',
      ['all true', 'count 3', 'count -1', 'all false'],
      ['format:settings/0/collision_count', 'springbonesimulator3d-collision-list-ignored'],
    ],
    [
      'errors on a collision past its count, below a larger count that the mode drops',
      ['all true', 'count 3', 'all false', 'count 1'],
      ['springbonesimulator3d-collision-index-out-of-range'],
    ],
  ])('%s', (_what, above, ruleNames) => {
    const content = `${simulator('all false', ...above)}\nsettings/0/collisions/2 = NodePath("A")`;
    expect(lint(content).map(({ ruleName }) => ruleName)).toEqual(ruleNames);
  });

  // Godot 4.6.3 gives an empty path for collision 0 of each file.
  it.each([
    ['a landed count below it, and a larger one that the mode drops', ['count 1', 'all true', 'count 2']],
    [
      'a count that the mode drops, and the same count where it lands',
      ['all true', 'count 1', 'all false', 'count 1'],
    ],
  ])('errors on a collision above %s', (_what, below) => {
    const [error, ...rest] = lint(simulator('all false', 'path A', ...below)).filter(({ ruleName }) =>
      ruleName.endsWith('-collision-index-out-of-range')
    );
    expect(rest).toEqual([]);
    expect(error?.message).toContain('0/0 (setting/collision) stand above the collision_count');
  });

  it('leaves a write that its mode ignores to the report on the mode', () => {
    expect(nestedErrors({ 'settings/0/joints/0/radius': 0.5 })).toEqual([]);
    expect(nestedErrors({ 'settings/0/collisions/0': 'NodePath("Sphere")' })).toEqual([]);
    expect(nestedErrors({ ...LISTED, 'settings/0/exclude_collisions/0': 'NodePath("Sphere")' })).toEqual([]);
  });
});
