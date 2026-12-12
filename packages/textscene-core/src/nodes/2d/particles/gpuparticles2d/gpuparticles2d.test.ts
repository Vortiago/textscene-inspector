import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { rendersOwnVisual } from '../../../../r3f/nodeSupport';
import { parseGPUParticles2D } from './parser';
import './index';
import './index.r3f';

describe('GPUParticles2D registration', () => {
  it('registers its own parser', () => {
    const registration = nodeRegistry.getRegistration('GPUParticles2D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseGPUParticles2D);
  });

  it('registers a component that draws its particles', () => {
    expect(nodeComponentRegistry.renderIntentOf('GPUParticles2D')).toBe('draws');
    expect(rendersOwnVisual('GPUParticles2D')).toBe('draws');
  });
});
