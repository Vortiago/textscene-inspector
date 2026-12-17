import { describe, expect, it } from 'vitest';
import { lint, node, scene } from '../../../../linter/testing/testkit';
import { errorsOf } from '../../../../linter/testing/tierLists.js';
import { registerPastCountRule } from './pastCountRule.js';
import '../boneconstraint3d/linterParser.js';
import '../aimmodifier3d/index.linter.js';
import '../fabrik3d/index.linter.js';
import '../twoboneik3d/index.linter.js';
import '../limitangularvelocitymodifier3d/index.linter.js';
import '../bonetwistdisperser3d/index.linter.js';
import '../springbonesimulator3d/index.linter.js';

/** One concrete class per registered rule, with a leaf its family declares. */
const CASES = [
  { type: 'AimModifier3D', count: 'setting_count', leaf: 'settings/#/amount', rule: 'boneconstraint3d' },
  { type: 'FABRIK3D', count: 'setting_count', leaf: 'settings/#/root_bone_name', rule: 'chainik3d' },
  { type: 'TwoBoneIK3D', count: 'setting_count', leaf: 'settings/#/use_virtual_end', rule: 'twoboneik3d' },
  {
    type: 'LimitAngularVelocityModifier3D',
    count: 'chain_count',
    leaf: 'chains/#/root_bone_name',
    rule: 'limitangularvelocitymodifier3d',
  },
  {
    type: 'BoneTwistDisperser3D',
    count: 'setting_count',
    leaf: 'settings/#/root_bone_name',
    rule: 'bonetwistdisperser3d',
  },
  {
    type: 'SpringBoneSimulator3D',
    count: 'setting_count',
    leaf: 'settings/#/root_bone_name',
    rule: 'springbonesimulator3d',
  },
] as const;

describe.each(CASES)('$type', ({ type, count, leaf, rule }) => {
  const noun = count === 'chain_count' ? 'chain' : 'setting';
  const ruleName = `${rule}-${noun}-index-out-of-range`;
  const lintWith = (properties: Record<string, string | number>) => lint(scene(node(type, properties)));
  const pastCount = (properties: Record<string, string | number>) =>
    lintWith(properties).filter((diagnostic) => diagnostic.ruleName === ruleName);
  const key = (index: string) => leaf.replace('#', index);

  it('reports an index equal to the count as an error', () => {
    const [diagnostic, ...rest] = pastCount({ [count]: 1, [key('1')]: '"x"' });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic?.message).toContain(`index(es) 1 fall outside ${count} (1).`);
  });

  it('reports nothing for an index below the count', () => {
    expect(pastCount({ [count]: 2, [key('1')]: '"x"' })).toEqual([]);
  });

  it('treats every index as past an absent count', () => {
    expect(pastCount({ [key('0')]: '"x"' })).toHaveLength(1);
  });

  it('leaves a negative index to the family validator', () => {
    const errors = errorsOf(lintWith({ [count]: 1, [key('-1')]: '"x"' }));
    expect(errors.map((error) => error.ruleName)).toEqual([expect.not.stringMatching(ruleName)]);
  });

  it('names each spelling of a past index', () => {
    const [diagnostic] = pastCount({ [count]: 0, [key('0')]: '"x"', [key('00')]: '"y"' });
    expect(diagnostic?.message).toContain('index(es) 0, 00 fall outside');
  });
});

it('states the engine refusal in the message', () => {
  const [diagnostic] = lint(scene(node('AimModifier3D', { 'settings/0/amount': 1 }))).filter(
    (found) => found.ruleName === 'boneconstraint3d-setting-index-out-of-range'
  );
  expect(diagnostic?.message).toBe(
    'BoneConstraint3D setting index(es) 0 fall outside setting_count (0). BoneConstraint3D::_set ' +
      'opens with ERR_FAIL_INDEX_V(which, settings.size(), false) (bone_constraint_3d.cpp:39), so no ' +
      'setter runs and these settings/<i>/… values are silently dropped on load.'
  );
});

it('refuses a family with no count key', () => {
  const family = {
    owner: 'SoftBody3D',
    prefix: 'attachments/',
    indexParse: 'to_int',
    countKey: { key: null, cite: 'soft_body_3d.cpp:178' },
    outOfBounds: { policy: 'dropped', at: 'soft_body_3d.cpp:222' },
  } as const;
  expect(() => registerPastCountRule(family)).toThrow('expected a count key on SoftBody3D attachments/');
});
