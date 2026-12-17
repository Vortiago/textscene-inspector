import { describe, expect, it } from 'vitest';
import '../../base/node2d/index';
import '../../base/node2d/index.r3f';
import '../path2d/index';
import '../path2d/index.r3f';
import './index';
import './index.r3f';
import { liveTreeOfText, treeSnapshot } from '../../../r3f/liveSceneTree.testkit';
import { solvedNodePatchesOf } from '../../../r3f/liveNodePatches';
import { relayInventory } from '../../shared/remotetransform/remoteTransforms';
import { followPlacements2D } from './followPlacements';

function sceneOf(follower: string, path = 'curve = SubResource("Line")') {
  return liveTreeOfText(
    '[gd_scene format=3]\n\n[sub_resource type="Curve2D" id="Line"]\n' +
      '_data = {"points": PackedVector2Array(0,0,0,0,0,0, 0,0,0,0,100,0)}\npoint_count = 2\n\n' +
      `[node name="Main" type="Node2D"]\n\n[node name="Track" type="Path2D" parent="."]\n${path}\n\n` +
      `[node name="Follower" type="PathFollow2D" parent="Track"]\n${follower}\n`
  );
}

function placementsOf(follower: string, path?: string) {
  const tree = sceneOf(follower, path);
  return followPlacements2D(relayInventory(tree).followers2D ?? new Map(), treeSnapshot(tree));
}

describe('followPlacements2D', () => {
  it('places a follower at its progress on the parent curve', () => {
    expect(placementsOf('progress = 40.0').get('Main/Track/Follower')).toEqual({
      position: { x: 40, y: 0 },
      rotation: 0,
    });
  });

  it('places no follower whose parent holds no curve', () => {
    expect(placementsOf('progress = 40.0', '').size).toBe(0);
  });

  it('patches the live tree, so a reader of world transforms sees the follower where it draws', () => {
    const tree = sceneOf('progress = 25.0\nh_offset = 5.0');
    expect(solvedNodePatchesOf(tree, treeSnapshot(tree)).get('Main/Track/Follower')).toMatchObject({
      position: { x: 30, y: 0 },
    });
  });
});
