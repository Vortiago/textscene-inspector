import { describe, expect, it } from 'vitest';
import { lint, node, scene } from './testing/testkit';
import { DECLARED_FAMILIES } from './testing/declaredFamilies.js';
import { resourceRuleRegistry } from './ResourceRuleRegistry.js';
import './index.js';

// Godot 4.6.3 keeps each default for the write above the count, and the stated value for the write below it.
const DROPPING_NODES: readonly [type: string, family: string, leaf: string, value: string][] = [
  ['ItemList', 'ITEM_LIST_ITEMS', 'text', '"x"'],
  ['TabBar', 'TAB_BAR_TABS', 'title', '"x"'],
  ['PopupMenu', 'POPUP_MENU_ITEMS', 'text', '"x"'],
  ['MenuButton', 'MENU_BUTTON_ITEMS', 'text', '"x"'],
  ['OptionButton', 'OPTION_BUTTON_ITEMS', 'text', '"x"'],
  ['FileDialog', 'FILE_DIALOG_OPTIONS', 'name', '"x"'],
  ['AimModifier3D', 'BONE_CONSTRAINT_3D_SETTINGS', 'amount', '0.25'],
  ['AimModifier3D', 'AIM_MODIFIER_3D_SETTINGS', 'use_euler', 'true'],
  ['ConvertTransformModifier3D', 'CONVERT_TRANSFORM_MODIFIER_3D_SETTINGS', 'apply/transform_mode', '1'],
  ['CopyTransformModifier3D', 'COPY_TRANSFORM_MODIFIER_3D_SETTINGS', 'copy', '1'],
  ['CCDIK3D', 'CHAIN_IK_3D_SETTINGS', 'root_bone_name', '"x"'],
  ['FABRIK3D', 'ITERATE_IK_3D_SETTINGS', 'target_node', 'NodePath("T")'],
  ['SplineIK3D', 'SPLINE_IK_3D_SETTINGS', 'path_3d', 'NodePath("T")'],
  ['TwoBoneIK3D', 'TWO_BONE_IK_3D_SETTINGS', 'target_node', 'NodePath("T")'],
  ['LimitAngularVelocityModifier3D', 'LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS', 'root_bone_name', '"x"'],
  ['BoneTwistDisperser3D', 'BONE_TWIST_DISPERSER_3D_SETTINGS', 'root_bone_name', '"x"'],
  ['SpringBoneSimulator3D', 'SPRING_BONE_SIMULATOR_3D_SETTINGS', 'root_bone_name', '"x"'],
];

const indexErrors = (type: string, properties: Record<string, string>) =>
  lint(scene(node(type, properties))).filter(({ ruleName }) => ruleName.endsWith('-index-out-of-range'));

describe.each(DROPPING_NODES)('%s writing %s %s', (type, name, leaf, value) => {
  const { prefix, countKey } = DECLARED_FAMILIES[name]!;
  const write = { [`${prefix}0/${leaf}`]: value };
  const count = { [countKey.key!]: '1' };

  it('errors once on an in-range index above the count key', () => {
    const [error, ...rest] = indexErrors(type, { ...write, ...count });
    expect(rest).toEqual([]);
    expect(error).toBeAtTier('error');
    expect(error?.message).toContain(`index(es) 0 stand above ${countKey.key} in the file`);
  });

  it('takes the same write below the count key', () => {
    expect(indexErrors(type, { ...count, ...write })).toEqual([]);
  });
});

it('covers each node family that drops a write past a count property', () => {
  const dropping = Object.entries(DECLARED_FAMILIES)
    .filter(([, { countKey, outOfBounds }]) => countKey.key !== null && outOfBounds.policy === 'dropped')
    .filter(([, { owner }]) => resourceRuleRegistry.getRulesForResourceType(owner).length === 0)
    .map(([name]) => name);
  expect([...new Set(DROPPING_NODES.map(([, name]) => name))].sort()).toEqual(dropping.sort());
});
