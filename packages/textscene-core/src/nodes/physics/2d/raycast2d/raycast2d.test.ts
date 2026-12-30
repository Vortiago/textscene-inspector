import { expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parseCast2D } from '../shared/parseCast2D';
import './index';
import './index.r3f';

it('registers a RayCast2D parser and a component that draws', () => {
  expect(nodeRegistry.getRegistration('RayCast2D')!.parser).toBe(parseCast2D);
  expect(nodeComponentRegistry.renderIntentOf('RayCast2D')).toBe('draws');
});
