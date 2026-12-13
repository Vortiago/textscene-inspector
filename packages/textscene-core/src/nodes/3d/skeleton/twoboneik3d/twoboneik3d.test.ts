import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { makeNode } from '../../../../parser/testing/parserKit';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../../base/node3d/Component';
import { parseTwoBoneIK3D } from './parser';
import './index';
import './index.r3f';

describe('TwoBoneIK3D registration', () => {
  it('registers the parser that reads the settings', () => {
    expect(nodeRegistry.getRegistration('TwoBoneIK3D')!.parser).toBe(parseTwoBoneIK3D);
  });

  it('reuses the Node3D component so children keep their transform space', () => {
    expect(nodeComponentRegistry.get('TwoBoneIK3D')).toBe(Node3D);
  });

  it('draws nothing of its own', () => {
    expect(nodeComponentRegistry.renderIntentOf('TwoBoneIK3D')).toBe('transform-only');
  });

  it('acts through the Skeleton3D pass', () => {
    expect(nodeComponentRegistry.scenePassTypeNames().has('TwoBoneIK3D')).toBe(true);
  });

  describe('pose modifier', () => {
    const reader = nodeComponentRegistry.poseModifierOf('TwoBoneIK3D')!;
    const world = { skeletonGlobal: identityTransform3D(), nodeGlobal: () => null };
    const rawProperties = {
      influence: '0.5',
      setting_count: '3',
      'settings/0/pole_direction': '1',
      'settings/0/target_node': 'NodePath("../../Target")',
      'settings/0/pole_node': 'NodePath("../../Pole")',
      'settings/2/pole_direction': '1',
    };
    const active = makeNode('Mod', 'TwoBoneIK3D', { rawProperties });
    const inactive = makeNode('Mod', 'TwoBoneIK3D', {
      rawProperties: { ...rawProperties, active: 'false' },
    });
    it('reads modifier influence', () => {
      expect(reader(active, world)?.influence).toBe(0.5);
    });
    it('tracks the active targets', () => {
      expect(reader.nodeTargets!(active)).toEqual(['../../Target', '../../Pole']);
    });
    it('skips inactive modifiers', () => {
      expect(reader(inactive, world)).toBeNull();
    });
    it('ignores inactive targets', () => {
      expect(reader.nodeTargets!(inactive)).toEqual([]);
    });
  });
});
