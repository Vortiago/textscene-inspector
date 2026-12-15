import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parseLimitAngularVelocityModifier3D } from './parser';
import { readLimitAngularVelocityModifier } from './limitAngularVelocityModifier';
import { Node3D } from '../../../base/node3d/Component';
import './index';
import './index.r3f';

describe('LimitAngularVelocityModifier3D registration', () => {
  it('registers its typed parser', () => {
    const registration = nodeRegistry.getRegistration('LimitAngularVelocityModifier3D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseLimitAngularVelocityModifier3D);
  });

  it('reuses the Node3D component so children keep their transform space', () => {
    expect(nodeComponentRegistry.get('LimitAngularVelocityModifier3D')).toBe(Node3D);
  });

  it('registers its pose edit', () => {
    expect(nodeComponentRegistry.renderIntentOf('LimitAngularVelocityModifier3D')).toBe('transform-only');
    expect(nodeComponentRegistry.poseModifierOf('LimitAngularVelocityModifier3D')).toBe(
      readLimitAngularVelocityModifier
    );
  });
});
