import { it, expect } from 'vitest';
import { poseTree, glbPoseNodes, displayPath } from './glbPoseTree';
import { afterLayoutWalk, rigScene, skeletonGlb } from './glbPoseTree.testkit';
import { liveNodePatches } from '../../liveNodePatches';
import { runPass, treeSnapshot } from '../../liveSceneTree.testkit';
import {
  attachmentClips,
  attachmentsForClip,
  playbackFrames,
  mixerPlacementInputs,
} from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import type { BoneTransport } from '../../../nodes/3d/skeleton3d/poseSample';
import { seatBoneAttachments } from '../../../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats';
import { LiveTree } from '../../liveSceneTree';

it('retains the projected and displayed patch across a layout walk', async () => {
  const { tree } = await rigScene(`[node name="Target" type="Node3D" parent="Model/Skeleton3D"]
[node name="Relay" type="RemoteTransform3D" parent="Model/Skeleton3D"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,1,0)
remote_path = NodePath("../Target")`);
  const initial = runPass(liveNodePatches, tree);
  const next = runPass(liveNodePatches, afterLayoutWalk(tree));
  for (const path of ['Root/Model/Target', 'Root/Model/Skeleton3D/Target']) {
    expect(initial.get(path)).toBeDefined();
    expect(next.get(path)).toBe(initial.get(path));
  }
});

it('samples a displayed bone track and publishes the translated rider pose', async () => {
  const { tree } = await rigScene(`[node name="Rig" type="Skeleton3D" parent="Model/Skeleton3D"]
bones/0/name = "Pivot"
bones/1/name = "Other"
[node name="Drive" type="BoneAttachment3D" parent="Model/Skeleton3D/Rig"]
bone_idx = 1
override_pose = true
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D/Rig"]
bone_idx = 0`);
  const rig = 'Root/Model/Rig';
  const roots = new Set([rig]);
  const frames = attachmentsForClip(playbackFrames(tree, treeSnapshot(tree), roots, []), roots);
  expect(frames.size).toBe(1);
  const clip = attachmentClips({
    name: 'Turn',
    sample(_, out) {
      out.set(rig, new Map([['Pivot', { position: [{ x: 4, y: 0, z: 0 }] }]]));
    },
  })(frames);
  const out = new Map<string, BoneTransport>();
  clip.sample(0.1, out, false);
  const rider = runPass(seatBoneAttachments, tree).get(rig + '/Flag')!;
  const sample = out.get(rider.posePath);
  if (!sample || !('drawn' in sample)) throw new Error('Missing sample');
  expect(rider.localUnder(sample).origin.x).toBe(4);
});

it('includes spatial mixer tracks on a translated external rig', async () => {
  const { tree } = await rigScene(`[node name="Rig" type="Skeleton3D" parent="Model/Skeleton3D"]
bones/0/name = "Pivot"
[node name="Flag" type="BoneAttachment3D" parent="."]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../Model/Skeleton3D/Rig")`);
  const rig = 'Root/Model/Rig';
  const roots = new Set([rig]);
  const tracks = [rig];
  const frames = attachmentsForClip(playbackFrames(tree, treeSnapshot(tree), roots, tracks), roots);
  expect(frames.size).toBe(1);
  const placement = mixerPlacementInputs(frames, tracks);
  expect(placement?.paths.has(rig)).toBe(true);
  const clip = attachmentClips(
    {
      name: 'Turn',
      sample(_, out) {
        out.set(rig, new Map([['Pivot', { position: [{ x: 4, y: 0, z: 0 }] }]]));
      },
    },
    {
      read(path, base) {
        expect(path).toBe(rig);
        return { ...base, origin: { x: 5, y: 0, z: 0 } };
      },
      present: () => undefined,
    }
  )(frames, placement);
  const out = new Map<string, BoneTransport>();
  clip.sample(0.1, out, false);
  const rider = runPass(seatBoneAttachments, tree).get('Root/Flag')!;
  const sample = out.get(rider.posePath);
  if (!sample || !('drawn' in sample)) throw new Error('Missing sample');
  expect(rider.localUnder(sample).origin.x).toBe(9);
});

it('keeps the imported rest on the frame and leaves content at identity', async () => {
  const nodes = glbPoseNodes(await skeletonGlb(), []);
  const skeleton = nodes.find((node) => node.type === 'Skeleton3D')!;
  const sword = skeleton.children.find((node) => node.name === 'Sword')!;
  expect(sword.type).toBe('BoneAttachment3D');
  expect(sword.properties.transform).toMatchObject({ origin: { x: 1.5, y: 0.5 } });
  expect(sword.children[0]?.properties.transform).toMatchObject({ origin: { x: 0, y: 0 } });
});

it('translates through an attached GLB and preserves unknown paths', async () => {
  const { tree } = await rigScene(`[node name="Inner" parent="Model/Skeleton3D" instance=ExtResource("1")]
[node name="Holder" type="Node3D" parent="Model/Skeleton3D/Inner/Skeleton3D"]
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D/Inner/Skeleton3D/Holder"]`);
  const projected = poseTree(tree);
  expect(poseTree(projected)).toBe(projected);
  const path = 'Root/Model/Skeleton3D/Inner/Skeleton3D/Holder/Flag';
  expect(displayPath(projected, path)).toBe('Root/Model/Inner/Holder/Flag');
  expect(displayPath(projected, path + '/Missing')).toBe(path + '/Missing');
  expect(displayPath(tree, path)).toBe(path);
});

it('keeps a scene child with an unresolved import path at the root', async () => {
  const { tree } = await rigScene('[node name="Flag" type="Node3D" parent="Model/Missing"]');
  expect(poseTree(tree).at('Root/Model/Flag')?.step.node.type).toBe('Node3D');
});

it('keeps the displayed seat and its pose source across a layout walk', async () => {
  const { tree } = await rigScene(`[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_idx = 1`);
  const path = 'Root/Model/Flag';
  const before = runPass(seatBoneAttachments, tree).get(path);
  expect(before?.bone).toBe(1);
  const after = runPass(seatBoneAttachments, afterLayoutWalk(tree)).get(path);
  expect(after).toBe(before);
});

it('projects a replacement GLB after a layout walk', async () => {
  const { tree } = await rigScene('');
  const path = 'Root/Model/Skeleton3D';
  const before = poseTree(tree).at(path)!.step.node;
  afterLayoutWalk(tree);
  const glb = await skeletonGlb();
  const next = new LiveTree(tree.roots, { ...tree.ctx, glbCache: { getCached: () => glb } });
  expect(poseTree(next).at(path)!.step.node).not.toBe(before);
});
