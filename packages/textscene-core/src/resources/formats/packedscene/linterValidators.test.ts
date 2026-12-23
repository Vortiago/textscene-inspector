import { describe, expect, it } from 'vitest';
import { validatorRegistry } from '../../../linter/ValidatorRegistry';
import { checkerFor, expectAccepted, expectError } from '../../../linter/testing/validatorCheck';
import './linterValidators';

const check = checkerFor('PackedScene');

const BUNDLE: Readonly<Record<string, string>> = {
  names: 'PackedStringArray("Root", "Node")',
  variants: '[ExtResource("1")]',
  node_count: '1',
  nodes: 'PackedInt32Array(-1, -1, 1, 0, -1, 0, 0)',
  conn_count: '0',
  conns: 'PackedInt32Array()',
  version: '3',
};

function bundled(overrides: Readonly<Record<string, string | undefined>> = {}): string {
  const entries = Object.entries({ ...BUNDLE, ...overrides }).filter(([, value]) => value !== undefined);
  return `{ ${entries.map(([key, value]) => `"${key}": ${value}`).join(', ')} }`;
}

describe('PackedScene _bundled', () => {
  it.each([
    ['names', 'packed_scene.cpp:1655'],
    ['variants', 'packed_scene.cpp:1656'],
    ['node_count', 'packed_scene.cpp:1657'],
    ['nodes', 'packed_scene.cpp:1658'],
    ['conn_count', 'packed_scene.cpp:1659'],
    ['conns', 'packed_scene.cpp:1660'],
  ])('errors on a bundle without %s, which %s refuses', (key, guard) => {
    expectError(check('_bundled', bundled({ [key]: undefined })), `no "${key}" key`, guard);
  });

  it('errors on a version above 3 and takes 3, or none', () => {
    expectError(check('_bundled', bundled({ version: '4' })), 'version 4', 'packed_scene.cpp:1668');
    expectAccepted(check('_bundled', bundled({ version: '3' })));
    expectAccepted(check('_bundled', bundled({ version: undefined })));
  });

  it.each([
    ['node_count', '8', '7', 'nodes', 'packed_scene.cpp:1672'],
    ['conn_count', '1', '0', 'conns', 'packed_scene.cpp:1676'],
  ])('errors on a %s of %s and takes %s, the size of %s (%s)', (count, refused, taken, list, guard) => {
    expectError(check('_bundled', bundled({ [count]: refused })), `"${count}" is ${refused}`, list, guard);
    expectAccepted(check('_bundled', bundled({ [count]: taken })));
  });

  it('counts the ints of an Array, which Godot converts, and none in another type', () => {
    expectAccepted(check('_bundled', bundled({ nodes: '[-1, -1, 1, 0, -1, 0, 0]' })));
    expectError(
      check('_bundled', bundled({ nodes: '"none"' })),
      '"node_count" is 1',
      'packed_scene.cpp:1672'
    );
  });

  it.each(['String, Variant', 'Variant, Variant'])('takes a bundle typed Dictionary[%s]', (types) => {
    expectAccepted(check('_bundled', `Dictionary[${types}](${bundled()})`));
  });

  it('errors on a bundle whose value type takes none of its lists', () => {
    expectError(check('_bundled', `Dictionary[String, int](${bundled()})`), '"names"');
  });

  it('errors on a value that is no Dictionary', () => {
    expectError(check('_bundled', '[]'), 'Dictionary literal');
  });

  it('cites the guards', () => {
    expect(validatorRegistry.declarationFor('PackedScene', '_bundled')!.grounding).toEqual({
      kind: 'enforced',
      cite: 'packed_scene.cpp:1655-1660, packed_scene.cpp:1668, packed_scene.cpp:1672, packed_scene.cpp:1676',
    });
  });
});
