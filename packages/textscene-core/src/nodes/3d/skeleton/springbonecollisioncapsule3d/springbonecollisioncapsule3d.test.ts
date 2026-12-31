import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parseSpringBoneCollisionCapsule3D } from './parser';
import './index';
import './index.r3f';

describe('SpringBoneCollisionCapsule3D registration', () => {
  it('registers the parser that reads its own size', () => {
    expect(nodeRegistry.getRegistration('SpringBoneCollisionCapsule3D')?.parser).toBe(
      parseSpringBoneCollisionCapsule3D
    );
  });

  // ADR-0045
  it('stays a declared gap while no spring bone meets it', () => {
    expect(nodeComponentRegistry.renderIntentOf('SpringBoneCollisionCapsule3D')).toBe('pending');
  });

  it('names the pass that seats it on its bone', () => {
    expect(nodeComponentRegistry.scenePassTypeNames().has('SpringBoneCollisionCapsule3D')).toBe(true);
  });
});
