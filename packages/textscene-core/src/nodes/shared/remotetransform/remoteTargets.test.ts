import { describe, expect, it } from 'vitest';
import { liveTreeOfText } from '../../../r3f/liveSceneTree.testkit.js';
import { remoteTargetsOf } from './remoteTargets.js';

const SOURCE = `[gd_scene format=3]

[node name="Main" type="Node3D"]

[node name="Controls" type="Node3D" parent="."]

[node name="Driver" type="RemoteTransform3D" parent="Controls"]
remote_path = NodePath("../../Brush")

[node name="Brush" type="Node3D" parent="."]

[node name="Other" type="Node3D" parent="."]

[node name="Loop" type="RemoteTransform3D" parent="."]
remote_path = NodePath("../Controls/Driver")
`;

describe('remote targets before a transform write', () => {
  const tree = liveTreeOfText(SOURCE);
  const controls = tree.at('Main/Controls')!;
  const driver = tree.at('Main/Controls/Driver')!;

  it('resolves pending and committed paths afresh on one tree, including cycles', () => {
    const other = 'NodePath("../../Other")';
    const paths = new Map([[driver.path, { remote_path: other }]]);
    expect([...remoteTargetsOf(tree, driver, new Map(), other)].sort()).toEqual(['Main/Brush', 'Main/Other']);
    expect(remoteTargetsOf(tree, controls, paths)).toEqual(['Main/Other']);
    expect(remoteTargetsOf(tree, driver, paths, 'NodePath("../../Loop")')).toEqual([
      'Main/Loop',
      'Main/Other',
    ]);
    expect(remoteTargetsOf(tree, driver, new Map())).toEqual(['Main/Brush']);
    expect(
      remoteTargetsOf(tree, controls, new Map([[driver.path, { remote_path: 'NodePath("..")' }]]))
    ).toEqual([]);
  });

  it.each([
    ['top_level', 'true'],
    ['use_global_coordinates', 'false'],
  ])('honors live %s when an ancestor moves', (name, value) => {
    const writes = new Map([[driver.path, { [name]: value }]]);
    expect(remoteTargetsOf(tree, controls, writes)).toEqual([]);
    expect(remoteTargetsOf(tree, driver, writes)).toEqual(['Main/Brush']);
  });

  it('stops a move at an intervening Node', () => {
    const plain = liveTreeOfText(SOURCE.replace('"Controls" type="Node3D"', '"Controls" type="Node"'));
    const root = plain.at('Main')!;
    // The other relay can still reach the driver across the break until its target is cleared.
    expect(remoteTargetsOf(plain, root, new Map())).toEqual(['Main/Controls/Driver', 'Main/Brush']);
    const detached = new Map([['Main/Loop', { remote_path: 'NodePath("")' }]]);
    expect(remoteTargetsOf(plain, root, detached)).toEqual([]);
  });
});
