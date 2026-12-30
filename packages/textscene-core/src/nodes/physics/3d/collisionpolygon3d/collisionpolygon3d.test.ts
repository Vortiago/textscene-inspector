import { expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { CollisionPolygon3D } from './Component';
import { parseCollisionPolygon3D } from './parser';
import './index';
import './index.r3f';

it('registers the parser of CollisionPolygon3D', () => {
  expect(nodeRegistry.getRegistration('CollisionPolygon3D')!.parser).toBe(parseCollisionPolygon3D);
});

it('registers the component of CollisionPolygon3D as transform-only, with no output in a game', () => {
  expect(nodeComponentRegistry.get('CollisionPolygon3D')).toBe(CollisionPolygon3D);
  expect(nodeComponentRegistry.renderIntentOf('CollisionPolygon3D')).toBe('transform-only');
});
