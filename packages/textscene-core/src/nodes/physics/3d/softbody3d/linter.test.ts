/**
 * SoftBody3D linter: the semantic rule, through `Linter`.
 *
 * Ports SoftBody3D::get_configuration_warnings (soft_body_3d.cpp:401-407):
 * `if (mesh.is_null()) warnings.push_back(RTR("This body will be ignored
 * until you set a mesh."));`.
 */

import { describe, expect, it } from 'vitest';
import {
  node,
  scene,
  expectClean,
  expectDiagnostic,
  expectNoDiagnostic,
  lint,
  lintRule,
} from '../../../../linter/testing/testkit';
import { errorsOf } from '../../../../linter/testing/tierLists';
import './linterParser';
import './linter';

describe('SoftBody3D Linter', () => {
  it('warns when no mesh is set, matching soft_body_3d.cpp:404-406', () => {
    expectDiagnostic(scene(node('SoftBody3D', {})), {
      ruleName: 'valid-softbody3d-mesh',
      severity: 'warning',
      nodeType: 'SoftBody3D',
      contains: ['mesh'],
    });
  });

  it('is clean once a mesh is set', () => {
    expectClean(
      scene(
        '[sub_resource type="BoxMesh" id="mesh_1"]',
        node('SoftBody3D', { mesh: 'SubResource("mesh_1")' })
      )
    );
  });

  it('does not fire for a plain MeshInstance3D (that node type has no such warning)', () => {
    expectNoDiagnostic(scene(node('MeshInstance3D', {})), {
      ruleName: 'valid-softbody3d-mesh',
    });
  });
});

describe('a SoftBody3D attachment outside pinned_points', () => {
  const OFFSET = 'Vector3(0, 1, 0)';
  const reported = (properties: Record<string, string>) =>
    lintRule(scene(node('SoftBody3D', properties)), 'softbody3d-attachment-index-out-of-range');

  it('errors on an index at the length, naming the index and the length (soft_body_3d.cpp:222)', () => {
    const [diagnostic, ...rest] = reported({ pinned_points: '[0, 3]', 'attachments/2/offset': OFFSET });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic?.message).toContain(
      'SoftBody3D attachment index(es) 2 fall outside the length 2 that pinned_points sets.'
    );
  });

  it('takes an index below the length', () => {
    expect(reported({ pinned_points: '[0, 3]', 'attachments/1/offset': OFFSET })).toEqual([]);
  });

  it('errors on every index when pinned_points is absent, the empty array', () => {
    const [diagnostic, ...rest] = reported({ 'attachments/0/offset': OFFSET });
    expect(rest).toEqual([]);
    expect(diagnostic?.message).toContain('index(es) 0 fall outside the length 0');
  });

  it.each(['[0, 3]', '[0, 3,]', 'PackedInt32Array(0, 3)', 'Array[int]([0, 3])'])(
    'counts two points in %s',
    (pinned_points) => {
      expect(reported({ pinned_points, 'attachments/1/offset': OFFSET })).toEqual([]);
      expect(reported({ pinned_points, 'attachments/2/offset': OFFSET })).toHaveLength(1);
    }
  );

  it.each(['5', '[0, 1abc]'])('leaves the malformed array %s to its own validator', (pinned_points) => {
    expect(reported({ pinned_points, 'attachments/4/offset': OFFSET })).toEqual([]);
  });

  it('leaves a negative index to the family validator', () => {
    const errors = errorsOf(lint(scene(node('SoftBody3D', { 'attachments/-1/offset': OFFSET }))));
    expect(errors.map((error) => error.ruleName)).toEqual(['format:attachments/-1/offset']);
  });

  it('errors on an attachment above pinned_points, which meets the empty array', () => {
    const [diagnostic, ...rest] = reported({ 'attachments/0/offset': OFFSET, pinned_points: '[0, 3]' });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic?.message).toContain('attachment index(es) 0 stand above pinned_points');
  });

  it('errors on an attachment that only a second pinned_points makes room for', () => {
    const lines = ['pinned_points = [1]', `attachments/2/offset = ${OFFSET}`, 'pinned_points = [1, 2, 3]'];
    const content = ['[gd_scene format=3]', '', '[node name="N" type="SoftBody3D"]', ...lines].join('\n');
    expect(lintRule(content, 'softbody3d-attachment-index-out-of-range')).toEqual([
      expect.objectContaining({ message: expect.stringContaining('index(es) 2 stand above pinned_points') }),
    ]);
  });
});
