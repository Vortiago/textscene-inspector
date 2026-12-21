import { describe, expect, it } from 'vitest';
import { reportedOn } from './eslintGuardHarness.mjs';

const CORE = 'packages/textscene-core/src';
const file = `${CORE}/nodes/physics/3d/physicalbone3d/Component.tsx`;

describe('the skeleton step guard', () => {
  it.each([
    "link.step.node.type === 'Skeleton3D'",
    "skeleton?.step.node.type !== 'Skeleton3D'",
    "'Skeleton3D' === step.node.type",
    "'Skeleton3D' !== step?.node.type",
  ])('refuses %s', async (code) => {
    expect(await reportedOn(code, file)).toEqual(['no-restricted-syntax']);
  });

  it.each([
    'isSkeleton3D(link.step)',
    "step.node.type === 'BoneAttachment3D'",
    "other.node.type === 'Skeleton3D'",
    "link.step.node.name === 'Skeleton3D'",
  ])('accepts %s', async (code) => {
    expect(await reportedOn(code, file)).toEqual([]);
  });

  it('allows the predicate itself and tests', async () => {
    const code = "step?.node.type === 'Skeleton3D'";
    expect(
      await reportedOn(
        `function isSkeleton3D(step) {return ${code};}`,
        `${CORE}/nodes/3d/skeleton3d/isSkeleton3D.ts`
      )
    ).toEqual([]);
    expect(await reportedOn(code, `${CORE}/r3f/liveSceneTree.test.ts`)).toEqual([]);
  });
});
