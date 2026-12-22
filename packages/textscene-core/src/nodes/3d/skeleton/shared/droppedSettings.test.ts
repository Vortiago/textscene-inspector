import { expect, it } from 'vitest';
import { BONE_CONSTRAINT_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { pastCountArm } from '../../../../linter/ruleArms.js';
import { lint, node, scene } from '../../../../linter/testing/testkit';
import { droppedSettingReport } from './droppedSettings.js';
import '../aimmodifier3d/index.linter.js';
import '../limitangularvelocitymodifier3d/index.linter.js';

const reported = (type: string, ruleName: string, properties: Record<string, string | number>) =>
  lint(scene(node(type, properties))).filter((diagnostic) => diagnostic.ruleName === ruleName);

it('states the engine refusal in the message', () => {
  const arm = pastCountArm(BONE_CONSTRAINT_3D_SETTINGS, 'test-index-out-of-range');
  const aim = {
    name: 'Aim',
    type: 'AimModifier3D',
    children: [],
    rawProperties: { 'settings/0/amount': '1' },
  };
  const [diagnostic] = droppedSettingReport(aim, BONE_CONSTRAINT_3D_SETTINGS, arm);
  expect(diagnostic?.message).toBe(
    'BoneConstraint3D setting index(es) 0 fall outside the length 0 that setting_count sets. ' +
      'BoneConstraint3D::_set opens with ERR_FAIL_INDEX_V(which, settings.size(), false) ' +
      '(bone_constraint_3d.cpp:39), so these settings/<i>/… values are dropped on load.'
  );
});

it('names the element and the array of a chains family', () => {
  const [diagnostic] = reported(
    'LimitAngularVelocityModifier3D',
    'limitangularvelocitymodifier3d-chain-index-out-of-range',
    { 'chains/0/root_bone_name': '"Hips"' }
  );
  expect(diagnostic?.message).toContain('chain index(es) 0 fall outside the length 0 that chain_count sets.');
  expect(diagnostic?.message).toContain('ERR_FAIL_INDEX_V(which, chains.size(), false)');
});

it('names each spelling of a past index', () => {
  const [diagnostic] = reported('AimModifier3D', 'boneconstraint3d-setting-index-out-of-range', {
    'settings/0/amount': 1,
    'settings/00/amount': 0.5,
  });
  expect(diagnostic?.message).toContain('index(es) 0, 00 fall outside');
});

// A key with no leaf sets no value even in range, and the unknown-leaf validator reports it.
it('reports no dropped write for a key with no leaf', () => {
  const diagnostics = reported('AimModifier3D', 'boneconstraint3d-setting-index-out-of-range', {
    setting_count: 1,
    'settings/5/': 1,
  });
  expect(diagnostics).toEqual([]);
});
