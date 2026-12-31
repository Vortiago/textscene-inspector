import { expect, it } from 'vitest';
import { nodeRegistry } from '../../../../core/NodeRegistry';
import { nodeComponentRegistry } from '../../../../r3f/NodeComponentRegistry';
import { rendersOwnVisual } from '../../../../r3f/nodeSupport';
import { CollisionPolygon3D } from './Component';
import { parseCollisionPolygon3D } from './parser';
import './index';
import './index.r3f';

it('registers the parser of CollisionPolygon3D', () => {
  expect(nodeRegistry.getRegistration('CollisionPolygon3D')!.parser).toBe(parseCollisionPolygon3D);
});

it('registers the component of CollisionPolygon3D as one that draws', () => {
  expect(nodeComponentRegistry.get('CollisionPolygon3D')).toBe(CollisionPolygon3D);
  expect(rendersOwnVisual('CollisionPolygon3D')).toBe('draws');
});
