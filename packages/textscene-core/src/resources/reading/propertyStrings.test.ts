import { expect, it } from 'vitest';
import { indexProperties, samePropertyStrings } from './propertyStrings';

it('indexes equal records from independent parses in the same bucket', () => {
  const first = { scale: '2', offset: '4' };
  const second = { ...first };
  expect(indexProperties(second).hash).toBe(indexProperties(first).hash);
  expect(samePropertyStrings(first, second)).toBe(true);
});

it('compares value strings even when their hashes collide', () => {
  const first = { resource_name: '"Aa"' };
  const second = { resource_name: '"BB"' };
  expect(indexProperties(first).hash).toBe(indexProperties(second).hash);
  expect(samePropertyStrings(first, second)).toBe(false);
});

it('distinguishes a different property, a missing property and a different setter order', () => {
  const original = { a: '1', b: '2' };
  expect(samePropertyStrings(original, { a: '1', c: '2' })).toBe(false);
  expect(samePropertyStrings(original, { a: '1' })).toBe(false);
  expect(samePropertyStrings(original, { b: '2', a: '1' })).toBe(false);
});
