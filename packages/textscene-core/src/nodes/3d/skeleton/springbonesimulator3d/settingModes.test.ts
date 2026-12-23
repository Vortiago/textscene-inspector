import { describe, expect, it } from 'vitest';
import { overlayPropertyWrites } from '../../../../parser/overridePropertyWrites.js';
import { isJointConfigLeaf, settingsInModes } from './settingModes.js';

const INDIVIDUAL = { 'settings/0/individual_config': 'true' };
const LISTED = { 'settings/0/enable_all_child_collisions': 'false' };

const counted = (properties: Record<string, string>, settingCount = 1) =>
  overlayPropertyWrites({ setting_count: String(settingCount) }, properties);
const refusedKeys = (properties: Record<string, string>, settingCount = 1) => [
  ...settingsInModes(counted(properties, settingCount)).refused.keys(),
];

describe('settingsInModes', () => {
  it('refuses a shared value below individual_config, and not above it', () => {
    const above = { 'settings/0/radius/value': '0.5' };
    const below = { 'settings/0/drag/value': '0.7' };
    expect(refusedKeys({ ...above, ...INDIVIDUAL, ...below })).toEqual(['settings/0/drag/value']);
  });

  it('refuses an excluded collision below the line that turns the flag off, and not above it', () => {
    const above = { 'settings/0/exclude_collision_count': '1' };
    const below = { 'settings/0/exclude_collisions/0': 'NodePath("A")' };
    expect(refusedKeys({ ...above, ...LISTED, ...below })).toEqual(['settings/0/exclude_collisions/0']);
  });

  it('refuses a joint value above individual_config, and not below it', () => {
    const above = { 'settings/0/joints/0/radius': '0.5' };
    const below = { 'settings/0/joints/0/drag': '0.7' };
    expect(refusedKeys({ ...above, ...INDIVIDUAL, ...below })).toEqual(['settings/0/joints/0/radius']);
  });

  it('refuses a collision above the line that turns the flag off, and not below it', () => {
    const above = { 'settings/0/collision_count': '1' };
    const below = { 'settings/0/collisions/0': 'NodePath("A")' };
    expect(refusedKeys({ ...above, ...LISTED, ...below })).toEqual(['settings/0/collision_count']);
  });

  it('takes a value whose key stands again where the mode allows it', () => {
    const refused = { ...INDIVIDUAL, 'settings/0/drag/value': '0.7' };
    const taken = { 'settings/0/individual_config': 'false', 'settings/0/drag/value': '0.5' };
    expect(refusedKeys(overlayPropertyWrites(refused, taken))).toEqual([]);
  });

  it('refuses a value below the second write of the flag, and not below its first', () => {
    const shared = { 'settings/0/individual_config': 'false', 'settings/0/radius/value': '0.5' };
    const individual = { ...INDIVIDUAL, 'settings/0/drag/value': '0.7' };
    expect(refusedKeys(overlayPropertyWrites(shared, individual))).toEqual(['settings/0/drag/value']);
  });

  it('gives the writes of each setting, where a refused one does not land', () => {
    const { settings } = settingsInModes(
      counted({ 'settings/0/radius/value': '1', ...INDIVIDUAL, 'settings/0/drag/value': '2' })
    );
    expect(settings.get(0)?.map(({ path, lands }) => [path, lands])).toEqual([
      ['radius/value', true],
      ['individual_config', true],
      ['drag/value', false],
    ]);
  });

  it('names the block, and the setting by its text and its index', () => {
    const properties = { 'settings/0/individual_config': 'true', 'settings/00/drag/value': '0.7' };
    expect([...settingsInModes(counted(properties)).refused.values()]).toEqual([
      { block: 'sharedConfig', indexText: '00', index: 0 },
    ]);
  });

  it('starts each setting in the modes of the constructor', () => {
    const properties = {
      ...INDIVIDUAL,
      'settings/1/radius/value': '0.5',
      'settings/1/joints/0/radius': '0.5',
      'settings/1/collision_count': '1',
    };
    expect(refusedKeys(properties, 2)).toEqual(['settings/1/joints/0/radius', 'settings/1/collision_count']);
  });

  // Godot 4.6.3 reads each of these flags as it stands here.
  it.each([
    ['"yes"', true],
    ['""', false],
    ['null', false],
    ['2.5', true],
    ['Vector3(0, 0, 0)', false],
    ['[1]', true],
  ])('casts the flag %s to a boolean, as `_set` does', (flag, isIndividual) => {
    const properties = { 'settings/0/individual_config': flag, 'settings/0/radius/value': '0.5' };
    expect(refusedKeys(properties)).toEqual(isIndividual ? ['settings/0/radius/value'] : []);
  });

  it('keeps the mode where Godot cannot read the flag (error case)', () => {
    const properties = { 'settings/0/individual_config': 'yes', 'settings/0/radius/value': '0.5' };
    expect(refusedKeys(properties)).toEqual([]);
  });

  // Godot 4.6.3 keeps the drag in each of these.
  it('reads no mode from a line above setting_count, which Godot drops', () => {
    const properties = { ...INDIVIDUAL, setting_count: '1', 'settings/0/drag/value': '0.7' };
    expect([...settingsInModes(properties).refused.keys()]).toEqual([]);
  });

  it('starts a setting that a lower count cuts in the modes of the constructor', () => {
    const cut = overlayPropertyWrites(counted(INDIVIDUAL), { setting_count: '0' });
    const regrown = overlayPropertyWrites(cut, { setting_count: '1', 'settings/0/drag/value': '0.7' });
    expect([...settingsInModes(regrown).refused.keys()]).toEqual([]);
  });

  it('leaves a setting past the count to the report on the count', () => {
    expect(refusedKeys({ 'settings/1/joints/0/radius': '0.5' })).toEqual([]);
  });
});

describe('isJointConfigLeaf', () => {
  it('takes a leaf that the config mode gates', () => {
    expect(isJointConfigLeaf('radius')).toBe(true);
  });

  // spring_bone_simulator_3d.cpp:123
  it('takes a gated leaf with a tail, which `_set` does not read', () => {
    expect(isJointConfigLeaf('radius/extra')).toBe(true);
  });

  it('leaves out the bone of a joint, which no setter reads', () => {
    expect(isJointConfigLeaf('bone')).toBe(false);
  });
});
