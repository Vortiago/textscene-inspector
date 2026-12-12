import { describe, expect, it } from 'vitest';
import { QUATERNION_IDENTITY } from '../../../../godot/math/quaternion';
import { VECTOR3_ZERO } from '../../../../godot/math/vector';
import { SecondaryDirection } from '../../../../godot/scene/skeletonModifier';
import { heading } from '../../../../parser/testing/parserKit';
import { parseTwoBoneIK3D } from './parser';
import { poleRoll, solveChain } from './solve';

const root = VECTOR3_ZERO;
const middle = { x: 1, y: 0, z: 0 };
const end = { x: 2, y: 0, z: 0 };
const pole = { x: 0, y: 1, z: 0 };

describe('solveChain', () => {
  it('places the elbow on the pole side for a reachable target', () => {
    const chain = solveChain(root, { ...end, x: 6 }, pole, 5, 5);
    expect(chain?.middle).toEqual({ x: 3, y: 4, z: 0 });
  });

  it('straightens at maximum reach for a distant target', () => {
    expect(solveChain(root, { ...end, x: 3 }, pole, 1, 1)).toEqual({ root, middle, end, pole });
  });

  it('folds to minimum reach for a target inside the inner radius', () => {
    expect(solveChain(root, middle, pole, 3, 1)?.end).toEqual(end);
  });

  it('rejects a target at the root', () => {
    expect(solveChain(root, root, pole, 1, 1)).toBeNull();
  });
});

describe('poleRoll', () => {
  const defaults = parseTwoBoneIK3D(heading('TwoBoneIK3D'), { setting_count: '1' }).settings[0]!;
  const setting = { ...defaults, poleDirection: SecondaryDirection.PLUS_Z };
  const chain = { root, middle, end, pole };

  it('turns the local Z axis toward the positive Y pole about X', () => {
    const roll = poleRoll(setting, chain, QUATERNION_IDENTITY);
    expect(Math.sin(roll)).toBeCloseTo(-1, 6);
  });

  it('leaves the joint unrolled without a pole direction', () => {
    expect(poleRoll(defaults, chain, QUATERNION_IDENTITY)).toBe(0);
  });

  it('ignores a collapsed lower segment', () => {
    expect(poleRoll(setting, { ...chain, end: middle }, QUATERNION_IDENTITY)).toBe(0);
  });
});
