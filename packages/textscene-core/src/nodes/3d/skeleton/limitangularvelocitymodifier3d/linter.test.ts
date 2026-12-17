import { describe, expect, it } from 'vitest';
import { lint, node, scene } from '../../../../linter/testing/testkit';
import { errorsOf } from '../../../../linter/testing/tierLists.js';
import './index.linter.js';

const RULE = 'limitangularvelocitymodifier3d-chain-index-out-of-range';
const pastCount = (properties: Record<string, string | number>) =>
  lint(scene(node('LimitAngularVelocityModifier3D', properties))).filter(
    (diagnostic) => diagnostic.ruleName === RULE
  );

describe('LimitAngularVelocityModifier3D chains/<i>/… indices against chain_count', () => {
  it('reports an index equal to the count as an error', () => {
    const [diagnostic, ...rest] = pastCount({ chain_count: 1, 'chains/1/root_bone_name': '"Hips"' });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic?.message).toContain('index(es) 1 fall outside chain_count (1).');
  });

  it('reports nothing for an index below the count', () => {
    expect(pastCount({ chain_count: 2, 'chains/1/root_bone_name': '"Hips"' })).toEqual([]);
  });

  it('treats every index as past an absent count', () => {
    expect(pastCount({ 'chains/0/root_bone_name': '"Hips"' })).toHaveLength(1);
  });

  it('leaves a negative index to the family validator', () => {
    const errors = errorsOf(
      lint(
        scene(
          node('LimitAngularVelocityModifier3D', { chain_count: 1, 'chains/-1/root_bone_name': '"Hips"' })
        )
      )
    );
    expect(errors.map((error) => error.ruleName)).toEqual([expect.not.stringMatching(RULE)]);
  });
});
