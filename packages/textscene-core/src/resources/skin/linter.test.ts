/**
 * Skin's properties: `bind_count` and the `bind/<i>/<leaf>` family, which `_get_property_list`
 * builds by hand (`scene/resources/3d/skin.cpp:132-139`).
 */

import { describe, expect, it } from 'vitest';
import { errorsOf } from '../../linter/testing/tierLists';
import { lint, lintRule, node, scene, subResource } from '../../linter/testing/testkit';
import { validatorRegistry } from '../../linter/ValidatorRegistry';
import './index.linter';

const find = (key: string) => validatorRegistry.findValidator('Skin', key);

/** Run the registered validator for `key`, or fail loudly when none resolves. */
function check(key: string, value: string) {
  const validator = find(key);
  expect(validator, `no validator for ${key}`).not.toBeNull();
  return validator!(key, value, 1);
}

const IDENTITY = 'Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0)';

describe('Skin properties written twice', () => {
  const dropped = (...lines: string[]) =>
    lint(
      [
        '[gd_scene format=3]',
        '',
        '[sub_resource type="Skin" id="s"]',
        ...lines,
        '',
        '[node name="N" type="Node3D"]',
      ].join('\n')
    ).filter(({ ruleName }) => ruleName === 'skin-bind-index-out-of-range');

  // Godot 4.6.3 keeps "b".
  it('takes a bind whose second write stands below bind_count', () => {
    expect(dropped('bind/0/name = &"a"', 'bind_count = 1', 'bind/0/name = &"b"')).toEqual([]);
  });

  // Godot 4.6.3 gives bind 2 no name.
  it('errors on a bind that only a second bind_count makes room for', () => {
    const [error, ...rest] = dropped('bind_count = 1', 'bind/2/name = &"c"', 'bind_count = 3');
    expect(rest).toEqual([]);
    expect(error?.message).toContain('index(es) 2 stand above bind_count');
  });
});

describe('Skin properties', () => {
  it('takes the values Godot writes', () => {
    expect(check('bind_count', '6')).toBeNull();
    expect(check('bind/0/name', '&"b0"')).toBeNull();
    expect(check('bind/0/bone', '3')).toBeNull();
    expect(check('bind/0/pose', IDENTITY)).toBeNull();
  });

  it('rejects a value the property cannot hold', () => {
    expect(check('bind_count', '"six"')).toBeAtTier('error');
    expect(check('bind/0/name', '3')).toBeAtTier('error');
    expect(check('bind/0/bone', '"b0"')).toBeAtTier('error');
    expect(check('bind/0/pose', 'Transform3D(1, 0, 0)')).toBeAtTier('error');
  });

  it('errors on a negative bind_count, which set_bind_count refuses (skin.cpp:34)', () => {
    expect(check('bind_count', '-1')).toBeAtTier('error');
  });

  it('takes -1, the bone Godot saves beside a name, and warns below it (skin.cpp:137)', () => {
    expect(check('bind/0/bone', '-1')).toBeNull();
    expect(check('bind/0/bone', '-2')).toBeAtTier('warning');
  });

  it('errors on a negative bind index, which set_bind_* refuses (skin.cpp:56)', () => {
    expect(check('bind/-1/bone', '0')).toBeAtTier('error');
  });

  it('reports a leaf `_set` does not recognise, which returns false (skin.cpp:107)', () => {
    const out = check('bind/0/bogus', '1');
    expect(out).toBeAtTier('error');
    expect(out?.message).toContain('bind/0/bogus');
  });
});

describe('a Skin bind outside bind_count', () => {
  const RULE = 'skin-bind-index-out-of-range';
  const sceneWith = (properties: Record<string, string>) =>
    scene(subResource('Skin', properties, 'Skin_1'), node('Node3D'));
  const reported = (properties: Record<string, string>) => lintRule(sceneWith(properties), RULE);

  it('errors on an index at the count, naming the index and the count (skin.cpp:56)', () => {
    const [diagnostic, ...rest] = reported({ bind_count: '2', 'bind/2/bone': '0' });
    expect(rest).toEqual([]);
    expect(diagnostic).toBeAtTier('error');
    expect(diagnostic).toMatchObject({ nodeName: 'Skin_1', nodeType: 'Skin', location: { line: 4 } });
    expect(diagnostic?.message).toContain(
      'Skin bind index(es) 2 fall outside the length 2 that bind_count sets.'
    );
  });

  it('takes an index below the count', () => {
    expect(reported({ bind_count: '2', 'bind/1/pose': IDENTITY })).toEqual([]);
  });

  it('errors once, on the heading, when bind_count is absent, which is 0', () => {
    const [diagnostic, ...rest] = reported({ 'bind/0/name': '&"b0"' });
    expect(rest).toEqual([]);
    expect(diagnostic).toMatchObject({ location: { line: 3 } });
    expect(diagnostic?.message).toContain('index(es) 0 fall outside the length 0');
  });

  it('errors on the body of a .tres', () => {
    const tres = '[gd_resource type="Skin" format=3]\n\n[resource]\nbind_count = 2\nbind/2/bone = 0\n';
    expect(lintRule(tres, RULE)).toHaveLength(1);
  });

  it('errors on a bind above bind_count, which meets the empty array', () => {
    const [diagnostic, ...rest] = reported({ 'bind/0/bone': '0', bind_count: '1' });
    expect(rest).toEqual([]);
    expect(diagnostic?.message).toContain('Skin bind index(es) 0 stand above bind_count');
  });

  it('leaves a malformed count and a negative index to their validators', () => {
    expect(reported({ bind_count: '"six"', 'bind/6/bone': '0' })).toEqual([]);
    const errors = errorsOf(lint(sceneWith({ bind_count: '1', 'bind/-1/bone': '0' })));
    expect(errors.map((error) => error.ruleName)).toEqual(['format:bind/-1/bone']);
  });
});
