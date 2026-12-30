import { describe, expect, it } from 'vitest';
import { ownerLinkOf } from './liveOwner';
import type { LiveLink } from './liveSceneTree';
import { liveTreeOfText } from './liveSceneTree.testkit';

const MAIN = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://outer.tscn" id="outer"]
[node name="Root" type="Node3D"]
[node name="Outer" parent="." instance=ExtResource("outer")]
[node name="Added" type="Node3D" parent="Outer"]
`;

const SCENES = {
  'res://outer.tscn': `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://inner.tscn" id="inner"]
[node name="Outer" type="Node3D"]
[node name="Inner" parent="." instance=ExtResource("inner")]
[node name="Below" type="Node3D" parent="Inner"]
`,
  'res://inner.tscn': `[gd_scene format=3]
[node name="Inner" type="Node3D"]
[node name="Own" type="Node3D" parent="."]
`,
};

/** The path of each node's owner, by the path of the node. */
function ownerPaths(): Record<string, string | null> {
  const tree = liveTreeOfText(MAIN, SCENES);
  const owners: Record<string, string | null> = {};
  tree.fold<readonly LiveLink[], void>([], (link, ancestors, descend) => {
    const owner = ownerLinkOf(tree, link, ancestors);
    owners[link.path] = owner && owner.path;
    descend([...ancestors, link]);
  });
  return owners;
}

describe('ownerLinkOf', () => {
  it('owns a node by the root of the instance whose scene declares it', () => {
    expect(ownerPaths()['Root/Outer/Inner/Own']).toBe('Root/Outer/Inner');
  });

  it('owns a node that a scene adds below an instance by the root of that scene', () => {
    expect(ownerPaths()).toMatchObject({
      'Root/Outer/Added': 'Root',
      'Root/Outer/Inner/Below': 'Root/Outer',
    });
  });

  it('gives the scene root no owner', () => {
    expect(ownerPaths()['Root']).toBeNull();
  });
});
