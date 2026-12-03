import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { rendersOwnVisual } from '../../../../../r3f/nodeSupport';
import './index';
import './index.r3f';
import { parseSphereCollision } from '../../volume/parseCollisionFields';

describe('GPUParticlesCollisionSphere3D registration', () => {
  it('registers the parser that reads the shape and what the server reads', () => {
    const registration = nodeRegistry.getRegistration('GPUParticlesCollisionSphere3D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseSphereCollision);
  });

  it('registers a component that acts on the particles it pairs with', () => {
    expect(nodeComponentRegistry.renderIntentOf('GPUParticlesCollisionSphere3D')).toBe('draws');
    expect(rendersOwnVisual('GPUParticlesCollisionSphere3D')).toBe('draws');
  });
});
