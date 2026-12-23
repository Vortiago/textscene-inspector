import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import {
  checkerFor,
  expectAccepted,
  expectError,
  expectWarning,
} from '../../../linter/testing/validatorCheck';
import './linterValidators';

const check = checkerFor('NavigationMesh');
const citeOf = (key: string) => validatorRegistry.declarationFor('NavigationMesh', key)!.grounding!.cite;

describe('NavigationMesh enum setters', () => {
  it.each([
    ['sample_partition_type', 'navigation_mesh.cpp:76'],
    ['geometry_parsed_geometry_type', 'navigation_mesh.cpp:85'],
    ['geometry_source_geometry_mode', 'navigation_mesh.cpp:121'],
  ])('errors on %s outside 0 to 2, which %s refuses', (key, guard) => {
    expectError(check(key, '-1'), '0-2 (got -1)');
    expectError(check(key, '3'), '0-2 (got 3)');
    for (const accepted of ['0', '1', '2']) expectAccepted(check(key, accepted));
    expect(citeOf(key)).toBe(guard);
  });
});

describe('NavigationMesh floors the setter shares with the hint', () => {
  it.each([
    ['border_size', '-0.01', '0.0', 'navigation_mesh.cpp:157'],
    ['agent_height', '-0.01', '0.0', 'navigation_mesh.cpp:166'],
    ['agent_radius', '-1.0', '0.0', 'navigation_mesh.cpp:175'],
    ['agent_max_climb', '-0.01', '0.0', 'navigation_mesh.cpp:184'],
    ['region_min_size', '-0.01', '0.0', 'navigation_mesh.cpp:202'],
    ['region_merge_size', '-0.01', '0.0', 'navigation_mesh.cpp:211'],
    ['edge_max_length', '-0.01', '0.0', 'navigation_mesh.cpp:220'],
    ['vertices_per_polygon', '2.99', '3.0', 'navigation_mesh.cpp:238'],
    ['detail_sample_distance', '0.09', '0.1', 'navigation_mesh.cpp:247'],
    ['detail_sample_max_error', '-0.01', '0.0', 'navigation_mesh.cpp:256'],
  ])('errors on %s = %s and takes %s, the floor of %s', (key, refused, floor, guard) => {
    expectError(check(key, refused), `got`, String(Number(refused)));
    expectError(check(key, '-inf'), '-Infinity');
    for (const accepted of [floor, 'inf', 'nan']) expectAccepted(check(key, accepted));
    expect(citeOf(key)).toBe(guard);
  });
});

describe('NavigationMesh floors below the floor of the hint', () => {
  it.each([
    ['cell_size', '0.0', '0.005', '0.01', 'navigation_mesh.cpp:139'],
    ['cell_height', '0.0', '0.005', '0.01', 'navigation_mesh.cpp:148'],
    ['edge_max_error', '-0.01', '0.0', '0.1', 'navigation_mesh.cpp:229'],
    ['agent_max_slope', '-0.01', '0.0', '0.02', 'navigation_mesh.cpp:193'],
  ])('errors on %s = %s, warns at %s and takes %s (%s)', (key, refused, stored, hintFloor, guard) => {
    expectError(check(key, refused), `(got ${Number(refused)})`);
    expectWarning(check(key, stored), hintFloor);
    expectAccepted(check(key, hintFloor));
    expect(citeOf(key)).toContain(guard);
  });

  it('errors on agent_max_slope above 90, where the guard is two-sided', () => {
    expectError(check('agent_max_slope', '90.01'), '(got 90.01)');
    expectError(check('agent_max_slope', 'inf'), 'Infinity');
    expectAccepted(check('agent_max_slope', '90.0'));
  });
});
