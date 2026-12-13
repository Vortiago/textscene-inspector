import { it, expect } from 'vitest';
import { checkRotations, modifierPoses, previewRotations } from './modifierPoses';
import { ribbonSource } from './ribbonSource';

it.each(modifierPoses)('$scene $variant matches Godot', (sample) => {
  checkRotations(sample, previewRotations(sample.source));
});

const aim = modifierPoses[0]!;

it('identifies an extra rotation on an untouched bone', () => {
  expect(() => checkRotations(aim, { ...aim.expected, b2: [0, 0, 0, 1] })).toThrow(
    /unit-aim-modifier-3d-ribbon\.tscn .*b2\.z.*0.*0\.5/
  );
});

it('accepts the opposite quaternion for the same rotation', () => {
  checkRotations(aim, { ...aim.expected, b3: [0, 0, 0.90181, -0.432133] });
});

it('preserves replacement patterns as literal path text', () => {
  const line = 'settings/0/reference_node = NodePath("$&")';
  expect(ribbonSource(aim.scene, { 'settings/0/reference_node': line }).split('\n')).toContain(line);
});

it('rejects a missing property before running either pose', () => {
  expect(() => ribbonSource(aim.scene, { missing: '' })).toThrow(aim.scene + ' lacks missing');
});
