import { expect, it } from 'vitest';
import { lint, node, scene } from '../../../../linter/testing/testkit';
import { pastCountReport } from './pastCount.js';
import { pastCountArm } from '../../../../linter/ruleArms.js';
import '../aimmodifier3d/index.linter.js';
import '../limitangularvelocitymodifier3d/index.linter.js';

const reported = (type: string, ruleName: string, properties: Record<string, string | number>) =>
  lint(scene(node(type, properties))).filter((diagnostic) => diagnostic.ruleName === ruleName);

it('states the engine refusal in the message', () => {
  const [diagnostic] = reported('AimModifier3D', 'boneconstraint3d-setting-index-out-of-range', {
    'settings/0/amount': 1,
  });
  expect(diagnostic?.message).toBe(
    'BoneConstraint3D setting index(es) 0 fall outside setting_count (0). BoneConstraint3D::_set ' +
      'opens with ERR_FAIL_INDEX_V(which, settings.size(), false) (bone_constraint_3d.cpp:39), so no ' +
      'setter runs and these settings/<i>/… values are silently dropped on load.'
  );
});

it('names the element and the array of a chains family', () => {
  const [diagnostic] = reported(
    'LimitAngularVelocityModifier3D',
    'limitangularvelocitymodifier3d-chain-index-out-of-range',
    { 'chains/0/root_bone_name': '"Hips"' }
  );
  expect(diagnostic?.message).toContain('chain index(es) 0 fall outside chain_count (0).');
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
it('reports no past-count write for a key with no leaf', () => {
  const diagnostics = reported('AimModifier3D', 'boneconstraint3d-setting-index-out-of-range', {
    setting_count: 1,
    'settings/5/': 1,
  });
  expect(diagnostics).toEqual([]);
});

it('refuses a family with no count key', () => {
  const family = {
    owner: 'SoftBody3D',
    prefix: 'attachments/',
    indexParse: 'to_int',
    countKey: { key: null, cite: 'soft_body_3d.cpp:178' },
    outOfBounds: { policy: 'dropped', at: 'soft_body_3d.cpp:222' },
  } as const;
  const arm = pastCountArm(family, 'softbody3d-attachment-index-out-of-range');
  const softBody = { name: 'SoftBody3D', type: 'SoftBody3D', children: [], rawProperties: {} };
  expect(() => pastCountReport(softBody, family, arm)).toThrow(
    'expected a count key on SoftBody3D attachments/'
  );
});
