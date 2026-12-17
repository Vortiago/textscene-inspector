import { describe, expect, it } from 'vitest';
import { lint, node, scene } from '../../../../linter/testing/testkit';
import { errorsOf } from '../../../../linter/testing/tierLists.js';
import '../aimmodifier3d/index.linter.js';

const RULE = 'boneconstraint3d-setting-index-out-of-range';
const pastCount = (properties: Record<string, string | number>) =>
  lint(scene(node('AimModifier3D', properties))).filter((diagnostic) => diagnostic.ruleName === RULE);

describe('BoneConstraint3D settings/<i>/… indices against setting_count', () => {
  it('reports an index equal to the count as an error', () => {
    const [diagnostic, ...rest] = pastCount({ setting_count: 1, 'settings/1/amount': 0.5 });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic?.message).toContain('index(es) 1 fall outside setting_count (1).');
  });

  it('reports nothing for an index below the count', () => {
    expect(pastCount({ setting_count: 2, 'settings/1/amount': 0.5 })).toEqual([]);
  });

  it('treats every index as past an absent count', () => {
    expect(pastCount({ 'settings/0/amount': 0.5 })).toHaveLength(1);
  });

  it('leaves a negative index to the family validator', () => {
    const errors = errorsOf(
      lint(scene(node('AimModifier3D', { setting_count: 1, 'settings/-1/amount': 0.5 })))
    );
    expect(errors.map((error) => error.ruleName)).toEqual([expect.not.stringMatching(RULE)]);
  });
});
