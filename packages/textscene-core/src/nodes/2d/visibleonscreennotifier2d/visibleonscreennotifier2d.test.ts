import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { VisibleOnScreenNotifier2D } from './Component';
import { parseVisibleOnScreenNotifier2D } from './parser';
import './index';
import './index.r3f';

describe('VisibleOnScreenNotifier2D registration', () => {
  it('registers its own parser', () => {
    expect(nodeRegistry.getRegistration('VisibleOnScreenNotifier2D')?.parser).toBe(
      parseVisibleOnScreenNotifier2D
    );
  });

  it('registers its own component', () => {
    expect(nodeComponentRegistry.get('VisibleOnScreenNotifier2D')).toBe(VisibleOnScreenNotifier2D);
  });

  it('is a canvas item', () => {
    expect(nodeComponentRegistry.isCanvasItem('VisibleOnScreenNotifier2D')).toBe(true);
  });
});
