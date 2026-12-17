import { describe, expect, it } from 'vitest';
import { liveTreeOfText } from './liveSceneTree.testkit';
import { deepestEditableNodeOf, isEditableInstanceAt } from './editableInstance';

const INNER = `[gd_scene format=3]

[node name="Inner" type="Node2D"]

[node name="Leaf" type="Node2D" parent="."]
`;

const PART = `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://inner.tscn" id="inner"]

[node name="Part" type="Node2D"]

[node name="Inner" parent="." instance=ExtResource("inner")]
`;

function mainWith(editable: string) {
  return `[gd_scene format=3]

[ext_resource type="PackedScene" path="res://part.tscn" id="part"]

[node name="Main" type="Node2D"]

[node name="Own" type="Node2D" parent="."]

[node name="Part" parent="." instance=ExtResource("part")]
${editable}`;
}

const SCENES = { 'res://part.tscn': PART, 'res://inner.tscn': INNER };

function deepest(editable: string, editablePaths: readonly string[], path: string) {
  const tree = liveTreeOfText(mainWith(editable), SCENES);
  return deepestEditableNodeOf(path, tree.roots, tree.ctx, editablePaths);
}

describe('deepestEditableNodeOf', () => {
  it('answers a node the edited scene owns', () => {
    expect(deepest('', [], 'Main/Own')).toBe('Main/Own');
  });

  it('answers the instance for a node inside a closed instance', () => {
    expect(deepest('', [], 'Main/Part/Inner/Leaf')).toBe('Main/Part');
  });

  it('answers the inner instance inside an editable one', () => {
    expect(deepest('[editable path="Part"]\n', ['Part'], 'Main/Part/Inner/Leaf')).toBe('Main/Part/Inner');
  });

  it('answers the instance root itself', () => {
    expect(deepest('', [], 'Main/Part')).toBe('Main/Part');
  });
});

describe('isEditableInstanceAt', () => {
  it('reads the flag the edited scene lists', () => {
    const tree = liveTreeOfText(mainWith('[editable path="Part"]\n'), SCENES);
    expect(isEditableInstanceAt('Main/Part', tree.roots, tree.ctx, ['Part'])).toBe(true);
  });
});
