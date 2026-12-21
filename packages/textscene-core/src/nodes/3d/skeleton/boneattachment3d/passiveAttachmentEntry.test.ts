import { animatedPose } from '../../testing/animatedPose.testkit';
import type { Transform3D } from '../../../../godot/math/transform3d.js';
import { expect, it, vi } from 'vitest';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { liveTreeOfText, runPass } from '../../../../r3f/liveSceneTree.testkit';
import { staticSnapshot } from '../../../../resources/reading/staticSnapshot.testkit';
import { treeSnapshot } from '../../../../r3f/liveSceneTree.testkit';
import { NO_PATCHES } from '../../../../r3f/nodePatch';
import { bindMeshesToSkeletons } from '../../skeleton3d/skeletonBindings';
import '../copytransformmodifier3d/index.r3f';
import { seatBoneAttachments } from './boneAttachmentSeats';
import { attachmentBindings } from './attachmentBindings';
import { attachmentClips, mixerPlacementInputs, playbackFrames } from './attachmentPlayback';
import type { BoneTransport } from '../../skeleton3d/poseSample';

const root = `[gd_scene format=3]
[node name="Root" type="Node3D"]
`;

function branch(name: string, other: string, file: number, bone: number): string {
  return `[node name="${name}" type="BoneAttachment3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,${file},0,0)
use_external_skeleton = true
external_skeleton = NodePath("../${other}/Rig")
bone_idx = 0
[node name="Rig" type="Skeleton3D" parent="${name}"]
bones/0/name = "b0"
bones/0/position = Vector3(${bone},0,0)
`;
}

const a = branch('A', 'B', 11, 2);
const b = branch('B', 'A', 31, 5);
const externalDriver = `[node name="Other" type="Skeleton3D" parent="."]
bones/0/name = "other"
[node name="Driver" type="BoneAttachment3D" parent="."]
use_external_skeleton = true
external_skeleton = NodePath("../Other")
bone_idx = 0
override_pose = true
`;

it.each([
  ['A before B', a + b, [18, 13]],
  ['B before A', b + a, [36, 38]],
  ['beside an external driver', a + b + externalDriver, [18, 13]],
] as const)('keeps the last signal in a pair of mutually carried skeletons: %s', (_, branches, origins) => {
  const seats = runPass(seatBoneAttachments, liveTreeOfText(root + branches));
  expect(['A', 'B'].map((name) => seats.get('Root/' + name)!.localUnder(null).origin.x)).toEqual(origins);
});

it('samples two listeners against the rig position at each callback', () => {
  const self = branch('A', 'A', 11, 2);
  const other = branch('B', 'A', 31, 5);
  for (const [branches, expected] of [
    [self + other, 15],
    [other + self, 13],
  ] as const) {
    const seats = runPass(seatBoneAttachments, liveTreeOfText(root + branches));
    expect(seats.get('Root/B')!.localUnder(null).origin.x).toBe(expected);
  }
});

it('shares the pose from the modifier with the skin and its rider', () => {
  const source =
    readFixture('unit-bone-attachment-3d-entry-order.tscn') +
    '\n[node name="Skin" type="MeshInstance3D" parent="."]\nskeleton = NodePath("../CopyRig")\n';
  const tree = liveTreeOfText(source);
  expect(runPass(bindMeshesToSkeletons, tree).get('Root/Skin')!.matrices[0]!.origin.x).toBe(0.5);
  expect(runPass(seatBoneAttachments, tree).get('Root/CopyRig/Copied')!.localUnder(null).origin.x).toBe(0.5);
});

it('reuses the passive entry order across twenty placement changes', () => {
  const tree = liveTreeOfText(readFixture('unit-bone-attachment-3d-entry-order.tscn'));
  const fold = vi.spyOn(tree, 'fold');
  const initial = attachmentBindings(tree, NO_PATCHES);
  fold.mockClear();
  for (let i = 0; i < 20; i++) expect(attachmentBindings(tree, new Map())).toBe(initial);
  expect(fold).not.toHaveBeenCalled();
});

it.each([
  ['Rig', 6, 6],
  ['Holder', 6, 15],
  ['Holder/Seat', 9, 9],
])('applies a later relay write to %s in its own space', (target, local, world) => {
  const source =
    root +
    `[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(6,0,0)
[node name="Holder" type="Node3D" parent="."]
[node name="Seat" type="BoneAttachment3D" parent="Holder"]
use_external_skeleton = true
external_skeleton = NodePath("../../Rig")
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,9,0,0)
remote_path = NodePath("../${target}")
`;
  const seat = runPass(seatBoneAttachments, liveTreeOfText(source)).get('Root/Holder/Seat')!;
  expect(seat.localUnder(null).origin.x).toBe(local);
  expect(seat.global.origin.x).toBe(world);
});

const staleBase = `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="A" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(2,0,0)
[node name="Seat" type="BoneAttachment3D" parent="A"]
external_skeleton = NodePath("..")
bone_idx = 0
transform = Transform3D(1,0,0,0,1,0,0,0,1,82,0,0)
[node name="B" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(4,0,0)
bones/1/name = "b1"
bones/1/position = Vector3(20,0,0)
[node name="Copy" type="CopyTransformModifier3D" parent="B"]
setting_count = 1
settings/0/apply_bone_name = "b0"
settings/0/reference_bone_name = "b1"
settings/0/copy = 1
settings/0/relative = false
`;
const staleInstance = `[gd_scene format=3]
[ext_resource type="PackedScene" path="res://stale-base.tscn" id="Base"]
[node name="Root" instance=ExtResource("Base")]
[node name="Seat" parent="A" index="0"]
use_external_skeleton = true
external_skeleton = NodePath("../../B")
`;
it('reads the addressed skeleton on the signal retained by instance setters', () => {
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': staleBase });
  expect(runPass(seatBoneAttachments, tree).get('Root/A/Seat')!.localUnder(null).origin.x).toBe(4);
});

it('lets a modifier read the identity pose of an out-of-range passive bone', () => {
  const source = readFixture('unit-bone-attachment-3d-entry-order.tscn').replace(
    'parent="Source"]\nbone_idx = 0',
    'parent="Source"]\nbone_idx = 8'
  );
  const seats = runPass(seatBoneAttachments, liveTreeOfText(source));
  expect(seats.get('Root/Source/Handle')!.localUnder(null).origin.x).toBe(0);
  expect(seats.get('Root/CopyRig/Copied')!.localUnder(null).origin.x).toBe(0);
});

function riderPositions(
  tree: ReturnType<typeof liveTreeOfText>,
  tracks: readonly string[],
  path = 'Root/A/Seat'
) {
  const seat = runPass(seatBoneAttachments, tree).get(path)!;
  const playback = playbackFrames(tree, treeSnapshot(tree), new Set(tracks.map((n) => 'Root/' + n)));
  const clip = attachmentClips({
    name: 'move',
    sample(time, out) {
      for (const name of tracks) {
        const x = (name === 'A' ? 9 : 23) + 10 * time;
        out.set('Root/' + name, animatedPose('b0', { position: { x, y: 0, z: 0 } }));
      }
    },
  })(playback);
  return [0.1, 0.3].map((time) => {
    const out = new Map<string, BoneTransport>();
    clip.sample(time, out, false, { delta: 0.1, restarts: false });
    const sample = out.get(seat.posePath);
    if (sample && 'correction' in sample) throw new Error('Expected a bone sample');
    const x = seat.localUnder(sample ?? null).origin.x;
    for (let i = 0; i < 3; i++) clip.advanceHeld?.(() => {});
    return x;
  });
}

it.each([
  [['B'], [4, 4], [2, 2]],
  [['A'], [4, 4], [2, 2]],
  [
    ['A', 'B'],
    [24, 26],
    [10, 12],
  ],
  [
    ['B', 'A'],
    [24, 26],
    [10, 12],
  ],
] as const)('rides only the retained signal when the clip tracks %j', (tracks, external, parented) => {
  const toExternal = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': staleBase });
  expect(riderPositions(toExternal, tracks)).toEqual(external);

  const toParent = liveTreeOfText(staleInstance.replace('stale-base', 'middle').replace('true', 'false'), {
    'res://middle.tscn': staleInstance,
    'res://stale-base.tscn': staleBase
      .split('[node name="Copy"')[0]!
      .replace('NodePath("..")', 'NodePath("../../B")'),
  });
  expect(riderPositions(toParent, tracks)).toEqual(parented);
});

it('projects only the two rigs joined by a retained signal in a driver-free scene', () => {
  const unrelated = Array.from(
    { length: 20 },
    (_, i) =>
      `[node name="Other${i}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
[node name="Rider" type="BoneAttachment3D" parent="Other${i}"]
bone_idx = 0
`
  ).join('');
  const tree = liveTreeOfText(staleInstance + unrelated, { 'res://stale-base.tscn': staleBase });
  expect([...playbackFrames(tree, treeSnapshot(tree)).frames.keys()].sort()).toEqual(['Root/A', 'Root/B']);
});

const observer = (
  rig: string,
  reference: string
) => `[node name="CopyRider" type="CopyTransformModifier3D" parent="${rig}"]
setting_count = 1
settings/0/apply_bone_name = "b1"
settings/0/reference_type = 1
settings/0/reference_node = NodePath("../../${reference}")
settings/0/copy = 1
settings/0/relative = false
[node name="Tip" type="BoneAttachment3D" parent="${rig}"]
bone_idx = 1
`;
const observedRig = (name: string, reference: string) =>
  `[node name="${name}" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/1/name = "b1"
` + observer(name, reference);

function sharedReference() {
  const rigs = Array.from({ length: 32 }, (_, i) => 'Rig' + i);
  const tree = liveTreeOfText(
    root +
      '[node name="Target" type="Node3D" parent="."]\n' +
      rigs.map((rig) => observedRig(rig, 'Target')).join('')
  );
  const roots = new Set(rigs.map((rig) => 'Root/' + rig));
  const tracks = rigs.map((rig) => 'Root/Unused' + rig);
  return { tree, roots, tracks };
}

it('indexes the track list once when selecting passive frames', () => {
  const { tree, roots, tracks } = sharedReference();
  const read = vi.fn(() => 'Root/Target');
  Object.defineProperty(tracks, tracks.length, { get: read });
  const playback = playbackFrames(tree, treeSnapshot(tree), roots, tracks);
  expect([...playback.frames.keys()]).toEqual([...roots]);
  expect(read).toHaveBeenCalledTimes(1);
});

it('visits each frame once for mixer placement, preserving track order, first base and relay precedence', () => {
  const { tree, roots, tracks } = sharedReference();
  const target = 'Root/Target';
  const relay = 'Root/Relay';
  const other = 'Root/Other';
  tracks.push(other, relay, target);
  const { frames } = playbackFrames(tree, treeSnapshot(tree), roots, tracks);
  let visits = 0;
  const inputs = new Map(
    [...frames].map(([path, frame], i) => {
      const local = frame.spatialLocals().get(target)!;
      return [
        path,
        {
          ...frame,
          relayTargets: i === 1 ? [relay] : [],
          spatialLocals() {
            visits++;
            return new Map([
              [target, local],
              [relay, local],
              [other, local],
            ]);
          },
        },
      ] as const;
    })
  );
  const placement = mixerPlacementInputs({ frames: inputs }, tracks)!;
  expect([...placement.paths]).toEqual([other, relay, target]);
  expect([...placement.spatial.keys()]).toEqual([other, target]);
  expect(placement.spatial.get(target)).toBe(frames.get('Root/Rig0')!.spatialLocals().get(target));
  expect(visits).toBe(roots.size);
});

it('dispatches simultaneous tracks in mixer order when a modifier reads a retained rider', () => {
  const base = staleBase.split('[node name="Copy"')[0]! + observer('B', 'A/Seat');
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': base });
  expect(riderPositions(tree, ['A', 'B'], 'Root/B/Tip')).toEqual([24, 26]);
  expect(riderPositions(tree, ['B', 'A'], 'Root/B/Tip')).toEqual([4, 24]);
});

it('keeps each tracked rig that reads a rider through the modifier chain', () => {
  const base =
    staleBase +
    observedRig('C', 'A/Seat') +
    `[node name="Mark" type="Node3D" parent="C/Tip"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)
` +
    observedRig('D', 'C/Tip/Mark');
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': base });
  expect(riderPositions(tree, ['A', 'B', 'C', 'D'], 'Root/D/Tip')).toEqual([25, 27]);
  expect(riderPositions(tree, ['D', 'C', 'B', 'A'], 'Root/D/Tip')).toEqual([5, 5]);
});

it('samples an external seat against the transform of its carried parent', () => {
  const base =
    staleBase +
    `[node name="C" type="Skeleton3D" parent="."]
bones/0/name = "b0"
bones/0/position = Vector3(30,0,0)
[node name="E" type="BoneAttachment3D" parent="A/Seat"]
use_external_skeleton = true
external_skeleton = NodePath("../../../C")
bone_idx = 0
`;
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': base });
  expect(riderPositions(tree, ['A', 'B', 'C'], 'Root/A/Seat/E')).toEqual([0, 0]);
  expect(riderPositions(tree, ['C', 'B', 'A'], 'Root/A/Seat/E')).toEqual([20, 2]);
});

it('reads a carried skeleton in the world space of the current signal', () => {
  const rig = observedRig('C', '../../Fixed')
    .replace('name="C" type="Skeleton3D" parent="."', 'name="C" type="Skeleton3D" parent="A/Seat"')
    .replaceAll('parent="C"', 'parent="A/Seat/C"');
  const base =
    staleBase +
    `[node name="Fixed" type="Node3D" parent="."]
transform = Transform3D(1,0,0,0,1,0,0,0,1,100,0,0)
` +
    rig;
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': base });
  expect(riderPositions(tree, ['A', 'B', 'A/Seat/C'], 'Root/A/Seat/C/Tip')).toEqual([76, 74]);
  expect(riderPositions(tree, ['A/Seat/C', 'B', 'A'], 'Root/A/Seat/C/Tip')).toEqual([96, 76]);
});

it('projects a modifier reading the target of a relay carried by the retained rider', () => {
  const base =
    staleBase +
    observedRig('C', 'Mark') +
    `[node name="Mark" type="Node3D" parent="."]
[node name="Relay" type="RemoteTransform3D" parent="A/Seat"]
transform = Transform3D(1,0,0,0,1,0,0,0,1,1,0,0)
remote_path = NodePath("../../../Mark")
`;
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': base });
  expect(riderPositions(tree, ['A', 'B', 'C'], 'Root/C/Tip')).toEqual([5, 25]);
  expect(riderPositions(tree, ['C', 'B', 'A'], 'Root/C/Tip')).toEqual([5, 25]);
});

it('reseats an instanced rig as its own external curve loads and changes', () => {
  const fixture = readFixture('unit-bone-attachment-3d-path-follow.tscn');
  const child = fixture
    .replace(
      /\[sub_resource type="Curve3D"[\s\S]*?point_count = 2/,
      '[ext_resource type="Curve3D" path="res://rig-path.tres" id="Track"]'
    )
    .replace('curve = SubResource("Curve")', 'curve = ExtResource("Track")');
  const main = `[gd_scene format=3]
[ext_resource type="Curve3D" path="res://wrong.tres" id="Track"]
[ext_resource type="PackedScene" path="res://child.tscn" id="Child"]
[node name="Root" type="Node3D"]
[node name="Instance" parent="." instance=ExtResource("Child")]
`;
  const tree = liveTreeOfText(main, { 'res://child.tscn': child });
  const curve = (x: number) => `[gd_resource type="Curve3D" format=3]
[resource]
_data = {"points": PackedVector3Array(0,0,0,0,0,0,${x},0,0,0,0,0,0,0,0,20,0,0), "tilts": PackedFloat32Array(0,0)}
point_count = 2
`;
  for (const [snapshot, expected] of [
    [treeSnapshot(tree), 0],
    [staticSnapshot({ 'res://rig-path.tres': curve(5), 'res://wrong.tres': curve(99) }), 5],
    [staticSnapshot({ 'res://rig-path.tres': curve(11) }), 11],
    [staticSnapshot({ 'res://rig-path.tres': curve(20) }), 0],
  ] as const) {
    const seats = seatBoneAttachments(tree, snapshot);
    expect(seats.get('Root/Instance/FromFollow')!.localUnder(null).origin.x).toBe(expected);
    expect(seats.get('Root/Instance/Follow/UnderFollow')!.localUnder(null).origin.x).toBeCloseTo(-expected);
  }
});

it('samples only the tracked external space after a follower and a rig have bound', () => {
  const tree = liveTreeOfText(readFixture('unit-bone-attachment-3d-path-follow.tscn'));
  const snapshot = treeSnapshot(tree);
  const rig = 'Track/Follow/Rig';
  const follow = 'Track/Follow';
  const tracks = [follow];
  expect(playbackFrames(tree, snapshot).frames.size).toBe(0);
  const playback = playbackFrames(tree, snapshot, new Set([rig]), tracks);
  expect([...playback.frames.keys()]).toEqual([rig]);
  let x = 5;
  const read = vi.fn((_path: string, base: Transform3D) => ({
    ...base,
    origin: { x, y: 0, z: 0 },
  }));
  const clip = attachmentClips(
    {
      name: 'move',
      sample(time, out) {
        out.set(rig, animatedPose('tip', { position: { x: time, y: 0, z: 0 } }));
      },
    },
    { read, present: () => undefined }
  )(playback, mixerPlacementInputs(playback, tracks));
  const out = new Map<string, BoneTransport>();
  clip.sample(0, out, false, { delta: 0.1, restarts: false });
  const lookup = vi.spyOn(tree, 'at');
  const fold = vi.spyOn(tree, 'fold');
  for (let t = 1; t <= 240; t++) {
    x++;
    clip.sample(t, out, false, { delta: 0.1, restarts: false });
    const sample = out.get(rig)!;
    expect('locals' in sample && sample.locals.get('Track/FromFollow')?.origin.x).toBe(x + t);
  }
  expect(read).toHaveBeenCalledTimes(241);
  expect(fold).not.toHaveBeenCalled();
  expect(lookup).not.toHaveBeenCalled();
});

it('releases the retained rider before another rig samples it without the emitting clip', () => {
  const base = staleBase.split('[node name="Copy"')[0]! + observer('B', 'A/Seat');
  const tree = liveTreeOfText(staleInstance, { 'res://stale-base.tscn': base });
  const seats = runPass(seatBoneAttachments, tree);
  const clip = attachmentClips(
    {
      name: 'blend',
      sample(time, out) {
        if (!time) out.set('Root/A', animatedPose('b0', { position: { x: 10, y: 0, z: 0 } }));
        out.set('Root/B', animatedPose('b0', { position: { x: 24, y: 0, z: 0 } }));
      },
    },
    { blendsBones: true, read: () => undefined, present: () => undefined }
  )(playbackFrames(tree, treeSnapshot(tree)));
  for (const time of [0, 1]) {
    const out = new Map<string, BoneTransport>();
    clip.sample(time, out, false, { delta: 0.1, restarts: false });
    for (const path of ['Root/A/Seat', 'Root/B/Tip']) {
      const seat = seats.get(path)!;
      const sample = out.get(seat.posePath);
      if (sample && 'correction' in sample) throw new Error('Expected a bone sample');
      expect(seat.localUnder(sample ?? null).origin.x).toBe(time ? 4 : 24);
    }
  }
});
