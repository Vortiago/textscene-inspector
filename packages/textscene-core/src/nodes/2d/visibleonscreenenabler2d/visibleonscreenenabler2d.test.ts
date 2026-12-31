import { describe, expect, it } from 'vitest';
import { nodeRegistry } from '../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../r3f/NodeComponentRegistry';
import { VisibleOnScreenNotifier2D } from '../visibleonscreennotifier2d/Component';
import { parseVisibleOnScreenNotifier2D } from '../visibleonscreennotifier2d/parser';
import './index';
import './index.r3f';

describe('VisibleOnScreenEnabler2D registration', () => {
  it("registers the notifier's parser", () => {
    expect(nodeRegistry.getRegistration('VisibleOnScreenEnabler2D')?.parser).toBe(
      parseVisibleOnScreenNotifier2D
    );
  });

  it("registers the notifier's component", () => {
    expect(nodeComponentRegistry.get('VisibleOnScreenEnabler2D')).toBe(VisibleOnScreenNotifier2D);
  });

  it('is a canvas item', () => {
    expect(nodeComponentRegistry.isCanvasItem('VisibleOnScreenEnabler2D')).toBe(true);
  });
});
