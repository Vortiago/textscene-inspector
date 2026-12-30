import { expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parseShapeCast2D } from './parser';
import './index';
import './index.r3f';

it('registers a ShapeCast2D parser and a component that draws', () => {
  expect(nodeRegistry.getRegistration('ShapeCast2D')!.parser).toBe(parseShapeCast2D);
  expect(nodeComponentRegistry.renderIntentOf('ShapeCast2D')).toBe('draws');
});
