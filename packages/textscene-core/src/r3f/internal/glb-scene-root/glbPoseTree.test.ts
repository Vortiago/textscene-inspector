import { posedSkeletonOf } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import { animatedPose } from '../../../nodes/3d/testing/animatedPose.testkit';
import { it, expect } from 'vitest';
import { poseTree, glbPoseNodes } from './glbPoseTree';
import {
  attachedRig,
  renamedAttachmentGlb,
  afterLayoutWalk,
  rigScene,
  skeletonGlb,
} from './glbPoseTree.testkit';
import { liveNodePatches } from '../../liveNodePatches';
import { runPass, treeSnapshot } from '../../liveSceneTree.testkit';
import {
  attachmentClips,
  playbackFrames,
  samePlayback,
  mixerPlacementInputs,
} from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import type { BoneTransport } from '../../../nodes/3d/skeleton3d/poseSample';
import { seatBoneAttachments } from '../../../nodes/3d/skeleton/boneattachment3d/boneAttachmentSeats';
import { LiveTree } from '../../liveSceneTree';
import { placedPropertiesOf } from '../../placedProperty';
import { instanceHeadingOf, liveClassOf } from '../../../resources/liveNode';
import '../../../nodes/3d/skeleton/physicalbonesimulator3d/index';
import '../../../nodes/3d/skeleton/physicalbonesimulator3d/index.r3f';

it('places an untyped rigged instance as a Node3D in the pose tree', async () => {
  const { tree } = await rigScene(`[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,12,0,0)
remote_path = NodePath("../Model")`);
  const model = tree.at('Root/Model')!;
  const projected = poseTree(tree).at(model.path)!.step.node;
  const placed = placedPropertiesOf(tree, treeSnapshot(tree));
  expect(placed(model, null, 'transform')).toMatchObject({
    value: [1, 0, 0, 0, 1, 0, 0, 0, 1, 12, 0, 0],
  });
  expect(liveClassOf(projected)).toBe('Node3D');
  expect(instanceHeadingOf(projected)).toBe(projected);
  expect(liveClassOf(model.step.node)).toBe('Node');
});

const SIMULATOR = '[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Model/Skeleton3D"]\n';
const bodyUnder = (parent: string) =>
  `[node name="Hip" type="PhysicalBone3D" parent="Model/Skeleton3D${parent}"]\nbone_name = "Hip"\n`;

// physical_bone_simulator_3d.cpp:366-380, skeleton_3d.cpp:274-285
it.each([
  ['a simulator', SIMULATOR + bodyUnder('/Simulator')],
  ["the skeleton's own simulator", bodyUnder('')],
])('runs the pose pass of an imported rig where %s seats a body', async (_, nodes) => {
  const { tree } = await rigScene(nodes);
  const projected = poseTree(tree);
  const rig = projected.at('Root/Model/Skeleton3D')!;
  expect(posedSkeletonOf(rig, projected, runPass(liveNodePatches, tree)).hasModifiers).toBe(true);
});

it('retains the projected and displayed patch across a layout walk', async () => {
  const { tree } = await rigScene(`[node name="Target" type="Node3D" parent="Model/Skeleton3D"]
[node name="Relay" type="RemoteTransform3D" parent="Model/Skeleton3D"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,1,0)
remote_path = NodePath("../Target")`);
  const initial = runPass(liveNodePatches, tree);
  const next = runPass(liveNodePatches, afterLayoutWalk(tree));
  const path = 'Root/Model/Skeleton3D/Target';
  expect(initial.has('Root/Model/Target')).toBe(false);
  expect(initial.get(path)).toBeDefined();
  expect(next.get(path)).toBe(initial.get(path));
});

it('samples a bone track and publishes the rider pose at the same path', async () => {
  const { tree } = await rigScene(`[node name="Rig" type="Skeleton3D" parent="Model/Skeleton3D"]
bones/0/name = "Pivot"
bones/1/name = "Other"
[node name="Drive" type="BoneAttachment3D" parent="Model/Skeleton3D/Rig"]
bone_idx = 1
override_pose = true
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D/Rig"]
bone_idx = 0`);
  const rig = 'Root/Model/Skeleton3D/Rig';
  const roots = new Set([rig]);
  const playback = playbackFrames(tree, treeSnapshot(tree), roots, []);
  expect(playback.frames.size).toBe(1);
  const clip = attachmentClips({
    name: 'Turn',
    sample(_, out) {
      out.set(rig, animatedPose('Pivot', { position: { x: 4, y: 0, z: 0 } }));
    },
  })(playback);
  const out = new Map<string, BoneTransport>();
  clip.sample(0.1, out, false, { delta: 0.1, restarts: false });
  const rider = runPass(seatBoneAttachments, tree).get(rig + '/Flag')!;
  const sample = out.get(rider.posePath);
  if (!sample || !('drawn' in sample)) throw new Error('Missing sample');
  expect(rider.localUnder(sample).origin.x).toBe(4);
});

it('includes spatial mixer tracks on an attached external rig', async () => {
  const { tree } = await rigScene(`[node name="Rig" type="Skeleton3D" parent="Model/Skeleton3D"]
bones/0/name = "Pivot"
[node name="Flag" type="BoneAttachment3D" parent="."]
bone_idx = 0
use_external_skeleton = true
external_skeleton = NodePath("../Model/Skeleton3D/Rig")`);
  const rig = 'Root/Model/Skeleton3D/Rig';
  const roots = new Set([rig]);
  const tracks = [rig];
  const playback = playbackFrames(tree, treeSnapshot(tree), roots, tracks);
  expect(playback.frames.size).toBe(1);
  const placement = mixerPlacementInputs(playback, tracks);
  expect(placement?.paths.has(rig)).toBe(true);
  const clip = attachmentClips(
    {
      name: 'Turn',
      sample(_, out) {
        out.set(rig, animatedPose('Pivot', { position: { x: 4, y: 0, z: 0 } }));
      },
    },
    {
      read(path, base) {
        expect(path).toBe(rig);
        return { ...base, origin: { x: 5, y: 0, z: 0 } };
      },
      present: () => undefined,
    }
  )(playback, placement);
  const out = new Map<string, BoneTransport>();
  clip.sample(0.1, out, false, { delta: 0.1, restarts: false });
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

it('resolves an attached GLB at the same path in both trees', async () => {
  const { tree } = await rigScene(`[node name="Inner" parent="Model/Skeleton3D" instance=ExtResource("1")]
[node name="Holder" type="Node3D" parent="Model/Skeleton3D/Inner/Skeleton3D"]
[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D/Inner/Skeleton3D/Holder"]`);
  const projected = poseTree(tree);
  expect(poseTree(projected)).toBe(projected);
  const path = 'Root/Model/Skeleton3D/Inner/Skeleton3D/Holder/Flag';
  expect(projected.at(path)?.raw.name).toBe('Flag');
  expect(tree.at(path)?.raw.name).toBe('Flag');
  expect(tree.at('Root/Model/Inner/Holder/Flag')).toBeNull();
});

it('keeps a scene child with an unresolved import path at the root', async () => {
  const { tree } = await rigScene('[node name="Flag" type="Node3D" parent="Model/Missing"]');
  expect(poseTree(tree).at('Root/Model/Flag')?.step.node.type).toBe('Node3D');
});

it('keeps the displayed seat and its pose source across a layout walk', async () => {
  const { tree } = await rigScene(`[node name="Flag" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_idx = 1`);
  const path = 'Root/Model/Skeleton3D/Flag';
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

it('keeps the imported path after a renamed attachment changes joint', async () => {
  const { tree } = await rigScene(attachedRig, await renamedAttachmentGlb('Hip'));
  const replacement = await renamedAttachmentGlb('Wrist');
  const next = new LiveTree(tree.roots, { ...tree.ctx, glbCache: { getCached: () => replacement } });
  const key = 'Root/Model/Armature/Skeleton3D/Sword/Rig';
  const bind = attachmentClips({
    name: 'Turn',
    sample(time, out) {
      out.set(key, animatedPose('Pivot', { position: { x: 8 * time, y: 0, z: 0 } }));
    },
  });
  for (const current of [tree, next]) {
    const seats = runPass(seatBoneAttachments, current);
    const seat = seats.get(key + '/Flag')!;
    expect(seat.posePath).toBe(key);
    expect(seats.has('Root/Model/Armature/Hip/Sword/Rig/Flag')).toBe(false);
    const selection = playbackFrames(current, treeSnapshot(current), new Set([key]));
    expect(samePlayback(selection, playbackFrames(current, treeSnapshot(current), new Set([key])))).toBe(
      true
    );
    const clip = bind(selection);
    for (const time of [0.25, 0.75, 0.125]) {
      const updates = new Map<string, BoneTransport>();
      clip.sample(time, updates, time === 0.125, { delta: 0.1, restarts: false });
      expect([...updates.keys()]).toEqual([key]);
      const value = updates.get(key);
      if (!value || !('drawn' in value)) throw new Error('Missing pose');
      expect(seat.localUnder(value).origin.x).toBe(8 * time);
    }
  }
});

it('shares global poses between authored and imported skeletons under one bone sample', async () => {
  const { tree } = await rigScene(`[node name="Authored" type="Skeleton3D" parent="."]
bones/0/name = "Armature"
bones/1/name = "Hip"
bones/1/parent = 0
bones/2/name = "Sword"
bones/2/parent = 1
bones/2/position = Vector3(1.5, 0.5, 0)`);
  const projected = poseTree(tree);
  const patches = runPass(liveNodePatches, tree);
  const pose = animatedPose('Hip', { rotation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 } });
  const read = (path: string) => {
    const rig = posedSkeletonOf(projected.at(path)!, projected, patches);
    return ['Armature', 'Hip', 'Sword'].map((name) => rig.globalPoseUnder(rig.findBone(name), pose));
  };
  const authored = read('Root/Authored');
  expect(authored[2]!.origin.x).toBeCloseTo(-0.5);
  expect(read('Root/Model/Skeleton3D')).toEqual(authored);
});
