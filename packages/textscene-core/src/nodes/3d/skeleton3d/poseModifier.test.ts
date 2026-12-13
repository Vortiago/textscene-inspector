import { describe, expect, it, vi } from 'vitest';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { makeNode } from '../../../parser/testing/parserKit';
import type { SkeletonModifier3DProperties } from '../skeleton/skeletonmodifier3d/types';
import { readerWithTargets } from './poseModifier';
import { BonePoses } from './skeletonPose';
import '../skeleton/skeletonmodifier3d/index';

function modifier(settings: string[][], active = true) {
  return makeNode('Mod', 'SkeletonModifier3D', {
    properties: { name: 'Mod', active, influence: 1, settings },
  });
}

describe('readerWithTargets', () => {
  const record = vi.fn();
  const reader = readerWithTargets<SkeletonModifier3DProperties & { settings: string[][] }>(
    (targets) => targets,
    ({ settings }, _poses, _skeleton, sample) => {
      for (const setting of settings) record(sample(setting));
    }
  );
  const skeletonGlobal = identityTransform3D();

  it('keeps target order across settings, including duplicates and incomplete sets', () => {
    const node = modifier([['B', 'A'], ['', 'B'], ['C']]);
    expect(reader.nodeTargets!(node)).toEqual(['B', 'A', 'B', 'C']);
  });

  it('returns no edit for an inactive modifier', () => {
    expect(reader(modifier([['A']], false), { skeletonGlobal, nodeGlobal: vi.fn() })).toBeNull();
  });

  it('reads a complete set in declaration order only during the edit', () => {
    const nodeGlobal = vi.fn((target: string) => (target === 'B' ? skeletonGlobal : null));
    const edit = reader(modifier([['B', 'A']]), { skeletonGlobal, nodeGlobal })!;
    expect(nodeGlobal).not.toHaveBeenCalled();
    edit.edit(new BonePoses([], false));
    expect(nodeGlobal.mock.calls).toEqual([['B'], ['A']]);
    expect(record).toHaveBeenLastCalledWith([skeletonGlobal, null]);
  });

  it('returns null for every slot without reading any target in an incomplete set', () => {
    const nodeGlobal = vi.fn(() => skeletonGlobal);
    reader(modifier([['B', '']]), { skeletonGlobal, nodeGlobal })!.edit(new BonePoses([], false));
    expect(nodeGlobal).not.toHaveBeenCalled();
    expect(record).toHaveBeenLastCalledWith([null, null]);
  });
});
