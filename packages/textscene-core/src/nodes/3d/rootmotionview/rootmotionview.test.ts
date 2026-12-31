import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { RootMotionView } from './Component';
import { parseRootMotionView } from './parser';
import './index';
import './index.r3f';

describe('RootMotionView registration', () => {
  it('registers its own parser', () => {
    expect(nodeRegistry.getRegistration('RootMotionView')?.parser).toBe(parseRootMotionView);
  });

  it('registers its own component', () => {
    expect(nodeComponentRegistry.get('RootMotionView')).toBe(RootMotionView);
  });
});
