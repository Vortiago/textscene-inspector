import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { rendersOwnVisual } from '../../../r3f/nodeSupport';
import { parseAnimatedSprite3D } from './parser';
import './index';
import './index.r3f';

describe('AnimatedSprite3D registration', () => {
  it('registers its own parse', () => {
    const registration = nodeRegistry.getRegistration('AnimatedSprite3D');
    expect(registration).not.toBeNull();
    expect(registration!.parser).toBe(parseAnimatedSprite3D);
  });

  it('registers a drawing component', () => {
    expect(nodeComponentRegistry.renderIntentOf('AnimatedSprite3D')).toBe('draws');
    expect(rendersOwnVisual('AnimatedSprite3D')).toBe('draws');
  });
});
