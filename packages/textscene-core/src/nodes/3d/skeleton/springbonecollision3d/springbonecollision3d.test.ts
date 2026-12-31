import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { Node3D } from '../../../base/node3d/Component';
import { parseSpringBoneCollision3D } from './parser';
import './index';
import './index.r3f';

describe('SpringBoneCollision3D registration', () => {
  it('registers the parser of the bone and its offsets', () => {
    const registration = nodeRegistry.getRegistration('SpringBoneCollision3D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseSpringBoneCollision3D);
  });

  it('reuses the Node3D component so children keep their transform space', () => {
    expect(nodeComponentRegistry.get('SpringBoneCollision3D')).toBe(Node3D);
  });

  it('registers a base component as a declared gap, so it still reads as not implemented', () => {
    expect(nodeComponentRegistry.renderIntentOf('SpringBoneCollision3D')).toBe('pending');
  });
});
