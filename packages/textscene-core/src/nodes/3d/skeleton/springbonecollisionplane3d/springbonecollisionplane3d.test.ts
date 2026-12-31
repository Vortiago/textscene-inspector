import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parseSpringBoneCollision3D } from '../springbonecollision3d/parser';
import './index';
import './index.r3f';

describe('SpringBoneCollisionPlane3D registration', () => {
  it('registers the parser that reads the bone of the base', () => {
    expect(nodeRegistry.getRegistration('SpringBoneCollisionPlane3D')?.parser).toBe(
      parseSpringBoneCollision3D
    );
  });

  // ADR-0045
  it('stays a declared gap while no spring bone meets it', () => {
    expect(nodeComponentRegistry.renderIntentOf('SpringBoneCollisionPlane3D')).toBe('pending');
  });

  it('names the pass that seats it on its bone', () => {
    expect(nodeComponentRegistry.scenePassTypeNames().has('SpringBoneCollisionPlane3D')).toBe(true);
  });
});
