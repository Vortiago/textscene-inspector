// @vitest-environment node
import { animatedPose } from '../../testing/animatedPose.testkit';
import { collectGarbage } from '../../../../utils/collectGarbage.testkit';
import { expect, it } from 'vitest';
import { TscnParser } from '../../../../parser/TscnParser';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { liveTreeOf } from '../../../../r3f/liveSceneTree';
import { contextOver, runPass, liveTreeOfText, treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { bindMeshesToSkeletons } from '../../skeleton3d/skeletonBindings';
import { attachmentClips, playbackFrames } from './attachmentPlayback';
import { seatBoneAttachments } from './boneAttachmentSeats';

it('releases a closed host while another instance of its driven PackedScene remains open', async () => {
  const parse = (text: string) => new TscnParser().parse(text);
  const child = parse(
    readFixture('unit-bone-attachment-3d-override-pose.tscn') +
      '\n[node name="Follower" type="BoneAttachment3D" parent="Skeleton3D"]\nbone_idx = 2\n'
  );
  function host(name: string) {
    const main = parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="res://rig.tscn" id="1"]
[node name="${name}" type="Node3D"]
[node name="Body" parent="." instance=ExtResource("1")]
`);
    return liveTreeOf(main.nodes, contextOver(main, { 'res://rig.tscn': child }));
  }
  const open = host('Open');
  const closed = ['skin', 'seat'].map((mode) => {
    const tree = host(mode);
    if (mode === 'skin') {
      expect(runPass(bindMeshesToSkeletons, tree).get('skin/Body/Ribbon')!.matrices[2]!.origin.x).toBeCloseTo(
        0.3
      );
    } else {
      expect(
        runPass(seatBoneAttachments, tree).get('seat/Body/Skeleton3D/Follower')!.localUnder(null).origin.x
      ).toBeCloseTo(0.3);
    }
    return new WeakRef(tree);
  });
  const path = 'Open/Body/Skeleton3D';
  const project = attachmentClips({
    name: 'held',
    sample(_t, out) {
      out.set(path, animatedPose('b0', { position: { x: 1, y: 0, z: 0 } }));
    },
  });
  const play = (tree: ReturnType<typeof host>) => {
    const clip = project(playbackFrames(tree, treeSnapshot(tree), new Set([path])));
    clip.sample(0.1, new Map(), false, { delta: 0.1, restarts: false });
    return clip;
  };
  const old = (() => {
    const tree = host('Open');
    play(tree);
    return new WeakRef(tree);
  })();
  const live = play(open);
  await collectGarbage([old]);
  expect(old.deref()).toBeUndefined();
  live.advanceHeld?.(() => {});
  for (const ref of closed) expect(ref.deref()).toBeUndefined();
  expect(
    runPass(seatBoneAttachments, open).get('Open/Body/Skeleton3D/Follower')!.global.origin.x
  ).toBeCloseTo(0.3);
});

it('releases a superseded loader snapshot of a still-open mixed relay and skeleton', async () => {
  const tree = liveTreeOfText(
    readFixture('unit-bone-attachment-3d-override-pose.tscn') +
      `
[node name="Seat" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 2
[node name="Relay" type="RemoteTransform3D" parent="Skeleton3D/Seat"]
remote_path = NodePath("../../../Holder")
[node name="Holder" type="Node3D" parent="."]
`
  );
  const old = (() => {
    const snapshot = treeSnapshot(tree);
    expect(playbackFrames(tree, snapshot).frames.size).toBeGreaterThan(0);
    return new WeakRef(snapshot);
  })();
  const open = treeSnapshot(tree);
  const frames = playbackFrames(tree, open);
  await collectGarbage([old]);
  expect(old.deref()).toBeUndefined();
  expect(playbackFrames(tree, open)).toBe(frames);
});
