import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../../r3f/NodeComponentRegistry';
import { rendersOwnVisual } from '../../../../../r3f/nodeSupport';
import './index';
import './index.r3f';
import { parseBoxAttractor } from '../../volume/parseCollisionFields';

describe('GPUParticlesAttractorBox3D registration', () => {
  it('registers the parser that reads the shape and what the server reads', () => {
    const registration = nodeRegistry.getRegistration('GPUParticlesAttractorBox3D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseBoxAttractor);
  });

  it('registers a component that acts on the particles it pairs with', () => {
    expect(nodeComponentRegistry.renderIntentOf('GPUParticlesAttractorBox3D')).toBe('draws');
    expect(rendersOwnVisual('GPUParticlesAttractorBox3D')).toBe('draws');
  });
});
