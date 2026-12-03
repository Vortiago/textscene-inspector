import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { rendersOwnVisual } from '../../../../../r3f/nodeSupport';
import './index';
import './index.r3f';
import { parseHeightField } from '../../volume/parseCollisionFields';

describe('GPUParticlesCollisionHeightField3D registration', () => {
  it('registers the parser that reads the shape and what the server reads', () => {
    const registration = nodeRegistry.getRegistration('GPUParticlesCollisionHeightField3D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseHeightField);
  });

  it('registers a component that acts on the particles it pairs with', () => {
    expect(nodeComponentRegistry.renderIntentOf('GPUParticlesCollisionHeightField3D')).toBe('draws');
    expect(rendersOwnVisual('GPUParticlesCollisionHeightField3D')).toBe('draws');
  });
});
