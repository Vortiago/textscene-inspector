import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parsePhysicalBone3D } from './parser';
import { PhysicalBone3D } from './Component';
import './index';
import './index.r3f';

describe('PhysicalBone3D registration', () => {
  it('registers its joint parser', () => {
    expect(nodeRegistry.getRegistration('PhysicalBone3D')?.parser).toBe(parsePhysicalBone3D);
  });

  it('registers its gizmo component', () => {
    expect(nodeComponentRegistry.get('PhysicalBone3D')).toBe(PhysicalBone3D);
  });

  it('declares that it draws', () => {
    expect(nodeComponentRegistry.renderIntentOf('PhysicalBone3D')).toBe('draws');
  });

  it('declares the scene pass that seats it on its bone', () => {
    expect(nodeComponentRegistry.scenePassTypeNames().has('PhysicalBone3D')).toBe(true);
  });
});
