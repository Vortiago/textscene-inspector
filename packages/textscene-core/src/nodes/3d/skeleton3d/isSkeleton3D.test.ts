import './index';
import '../../node/index';
import { expect, it } from 'vitest';
import { makeNode } from '../../../parser/testing/parserKit';
import { isSkeleton3D } from './isSkeleton3D';

it('recognizes a pose source by its type, independent of its name', () => {
  expect(isSkeleton3D({ node: makeNode('Rig', 'Skeleton3D') })).toBe(true);
  expect(isSkeleton3D({ node: makeNode('Skeleton3D', 'Node') })).toBe(false);
  expect(isSkeleton3D(null)).toBe(false);
  expect(isSkeleton3D(undefined)).toBe(false);
});
