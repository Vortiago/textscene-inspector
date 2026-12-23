import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import {
  checkerFor,
  expectAccepted,
  expectError,
  expectWarning,
} from '../../../linter/testing/validatorCheck';
import './linterValidators';

const check = checkerFor('NavigationPolygon');
const citeOf = (key: string) => validatorRegistry.declarationFor('NavigationPolygon', key)!.grounding!.cite;

describe('NavigationPolygon setters that refuse a number', () => {
  it.each([
    ['sample_partition_type', 1, 'navigation_polygon.cpp:437'],
    ['parsed_geometry_type', 2, 'navigation_polygon.cpp:446'],
    ['source_geometry_mode', 2, 'navigation_polygon.cpp:482'],
  ])('errors on %s outside 0 to %i, which %s refuses', (key, last, guard) => {
    expectError(check(key, '-1'), `0-${last} (got -1)`);
    expectError(check(key, String(last + 1)), `0-${last} (got ${last + 1})`);
    expectAccepted(check(key, '0'));
    expectAccepted(check(key, String(last)));
    expect(citeOf(key)).toBe(guard);
  });

  it.each([
    ['border_size', 'navigation_polygon.cpp:428'],
    ['agent_radius', 'navigation_polygon.cpp:500'],
  ])('errors on a negative %s, which %s refuses', (key, guard) => {
    expectError(check(key, '-0.01'), 'non-negative (got -0.01)');
    expectAccepted(check(key, '0.0'));
    expect(citeOf(key)).toBe(guard);
  });

  it('only warns on a cell_size of 0, which set_cell_size stores (navigation_polygon.cpp:419)', () => {
    expectWarning(check('cell_size', '0.0'), '1');
    expectWarning(check('cell_size', '-3.0'), '1');
  });
});

describe('NavigationPolygon typed arrays', () => {
  it.each([
    ['polygons', 'PackedInt32Array(0, 1, 2)', 'navigation_polygon.cpp:98'],
    ['outlines', 'PackedVector2Array(0, 0, 9, 0, 9, 9)', 'navigation_polygon.cpp:121'],
  ])('errors on an element %s cannot take, which empties the array', (key, element, guard) => {
    expectError(check(key, `[${element}, 5]`), 'got int at index 1', guard);
    expectError(check(key, `[${element}, null]`), 'got Nil at index 1', guard);
    expectError(check(key, 'Array[int]([1])'), 'Array[int]', guard);
    expectAccepted(check(key, `[${element}]`));
    expectAccepted(check(key, '[]'));
    expect(citeOf(key)).toBe(guard);
  });

  it('takes an element that converts strictly to the element type (array.cpp:260)', () => {
    expectAccepted(check('polygons', 'Array[PackedInt32Array]([PackedInt32Array(0, 1, 2)])'));
    expectAccepted(check('polygons', '[[0, 1, 2]]'));
    expectAccepted(check('polygons', 'Array[Array]([[0, 1, 2]])'));
    expectError(check('polygons', '[PackedInt64Array(0, 1, 2)]'), 'got PackedInt64Array at index 0');
  });

  it('errors on an index no int32 holds and warns on a fraction (variant_parser.cpp:1430)', () => {
    expectError(check('polygons', '[PackedInt32Array(0, 1, 2), PackedInt32Array(0, inf, 2)]'), '"inf"');
    expectWarning(check('polygons', '[PackedInt32Array(0, 1.5, 2)]'), 'stores 1');
  });
});
