import { expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { parseCollisionPolygon2D } from './parser';
import './index';
import './index.r3f';

it('registers a CollisionPolygon2D parser and a component that draws', () => {
  expect(nodeRegistry.getRegistration('CollisionPolygon2D')!.parser).toBe(parseCollisionPolygon2D);
  expect(nodeComponentRegistry.renderIntentOf('CollisionPolygon2D')).toBe('draws');
});
