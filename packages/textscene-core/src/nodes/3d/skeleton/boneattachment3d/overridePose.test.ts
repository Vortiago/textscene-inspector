import { animatedPose } from '../../testing/animatedPose.testkit';
import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../../godot/math/transform3d';
import { readFixture } from '../../../../linter/testing/fixtureCheck';
import { liveTreeOfText, runPass } from '../../../../r3f/liveSceneTree.testkit';
import { NO_PATCHES } from '../../../../r3f/nodePatch';
import { bindMeshesToSkeletons, posedSkeletonOf } from '../../skeleton3d/skeletonBindings';
import { seatBoneAttachments } from './boneAttachmentSeats';
import '../copytransformmodifier3d/index.r3f';

const ribbon = readFixture('unit-bone-attachment-3d-override-pose.tscn');
const driverAt = ribbon.indexOf('[node name="Driver"');
const rig = ribbon.slice(0, driverAt);
const driver = ribbon.slice(driverAt, ribbon.indexOf('[node name="GreenBox"'));
const local = '1, 0, 0, 0, 1, 0, 0, 0, 1, 0.3, -0.1, 0';
const holder =
  '[node name="Holder" type="Node3D" parent="."]\ntransform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.2, 0, 0)\n';
const external = driver
  .replace(
    'parent="Skeleton3D"]',
    'parent="Holder"]\nuse_external_skeleton = true\nexternal_skeleton = NodePath("../../Skeleton3D")'
  )
  .replace('0.3, -0.1', '0.1, 0.1');
const nestedExternal = external
  .replace('parent="Holder"', 'parent="Skeleton3D/Holder"')
  .replace('../../Skeleton3D', '../..');
const second = driver.replace('"Driver"', '"Second"').replace('0.3, -0.1', '-0.25, 0.21');
const follower = '[node name="Follower" type="BoneAttachment3D" parent="Skeleton3D"]\nbone_name = "b5"\n';

const copy = readFixture('unit-copy-transform-modifier-3d-ribbon.tscn');
const modifier = copy.slice(copy.indexOf('[node name="CopyTransform'), copy.indexOf('[node name="Ribbon"'));

function posed(text: string) {
  const tree = liveTreeOfText(text);
  return posedSkeletonOf(tree.at('Root/Skeleton3D')!, tree, NO_PATCHES);
}

const position = (x: number, y: number, z = 0) => ({
  x: expect.closeTo(x, 5),
  y: expect.closeTo(y, 5),
  z: expect.closeTo(z, 5),
});

describe('a BoneAttachment3D that writes its pose', () => {
  it('gives b2 the complete attachment transform and carries b5 with it', () => {
    const skeleton = posed(ribbon);
    expect(skeleton.globalPose(2)).toEqual({ ...identityTransform3D(), origin: position(0.3, -0.1) });
    expect(skeleton.globalPose(5).origin).toEqual(position(0.3, -0.7));
  });

  it('passes the written bone to the automatic skin, a named skin and another attachment', () => {
    const tree = liveTreeOfText(ribbon + follower);
    const skin = runPass(bindMeshesToSkeletons, tree).get('Root/Ribbon')!;
    expect(skin.matrices[2]!.origin).toEqual(position(0.3, -0.2));
    expect(
      skin.withSkin([{ name: 'b5', bone: -1, pose: identityTransform3D() }]).matrices[0]!.origin
    ).toEqual(position(0.3, -0.7));
    const seats = runPass(seatBoneAttachments, tree);
    expect(seats.get('Root/Skeleton3D/Follower')?.global.origin).toEqual(position(0.3, -0.7));
    expect(seats.has('Root/Skeleton3D/Driver')).toBe(false);
  });

  it('starts a clip with the written bones and restores them when it stops', () => {
    const skeleton = posed(ribbon);
    const clip = animatedPose('b3', { position: { x: 0, y: 1, z: 0 } });
    expect(skeleton.globalPoseUnder(5, clip).origin).toEqual(position(0.3, 0.5));
    expect(skeleton.globalPose(5).origin).toEqual(position(0.3, -0.7));
  });

  it('keys a driven skeleton to the current placement of its driver', () => {
    const tree = liveTreeOfText(ribbon);
    const skeleton = tree.at('Root/Skeleton3D')!;
    const transform = { ...identityTransform3D(), origin: { x: 1, y: 2, z: 3 } };
    const patches = new Map([['Root/Skeleton3D/Driver', { transform }]]);
    expect(posedSkeletonOf(skeleton, tree, NO_PATCHES).globalPose(2).origin).toEqual(position(0.3, -0.1));
    expect(posedSkeletonOf(skeleton, tree, patches).globalPose(2).origin).toEqual(position(1, 2, 3));
    expect(posedSkeletonOf(skeleton, tree, NO_PATCHES).globalPose(2).origin).toEqual(position(0.3, -0.1));
  });

  it('writes the external transform in skeleton space from a translated holder', () => {
    expect(posed(rig + holder + external).globalPose(2).origin).toEqual(position(0.3, 0.1));
  });

  it.each([
    [false, -2.875, 1.95, 2, 1.346291],
    [true, -2.9, 1.9, -1, 1],
  ] as const)(
    'decomposes the external basis under reflection and shear with top_level=%s',
    (top, x, y, yx, xy) => {
      const movedRig = rig.replace(
        'bones/0/name',
        'transform = Transform3D(0, -1, 0, 1, 0, 0, 0, 0, 2, 2, 3, 0)\nbones/0/name'
      );
      const sheared = holder.replace('1, 0, 0, 0, 1, 0', '-2, 0.5, 0, 0, 1.25, 0');
      const pose = posed(movedRig + sheared + external + `top_level = ${top}\n`).globalPose(2);
      expect(pose.origin).toEqual(position(x, y));
      expect(pose.basis_x).toEqual(position(0, xy));
      expect(pose.basis_y).toEqual(position(yx, 0));
      expect(pose.basis_z).toEqual(position(0, 0, 0.5));
    }
  );

  it.each([
    ['missing bone', driver.replace('bone_idx = 2', 'bone_name = "ghost"')],
    ['index past the last bone', driver.replace('bone_idx = 2', 'bone_idx = 6')],
    ['missing skeleton', holder + external.replace('../../Skeleton3D', '../../Other')],
  ])('keeps every file pose with a %s', (_, attachment) => {
    expect(posed(rig + attachment).skin.matrices).toEqual(posed(rig).skin.matrices);
  });

  it.each([
    [driver + second, 0.3, -0.1],
    [second + driver, -0.25, 0.21],
  ] as const)('flushes two writes on one bone in reverse entry order (%#)', (nodes, x, y) => {
    expect(posed(rig + nodes).globalPose(2).origin).toEqual(position(x, y));
  });

  it.each([true, false])(
    'converts the descendant write against its written parent, with parent first=%s',
    (first) => {
      const child = second.replace('bone_idx = 2', 'bone_idx = 4');
      const pose = posed(rig + (first ? driver + child : child + driver));
      expect(pose.globalPose(2).origin).toEqual(position(0.3, -0.1));
      expect(pose.globalPose(4).origin).toEqual(position(-0.25, 0.21));
    }
  );

  it('reads an external driver below a seated attachment', () => {
    const seat = holder.replace(
      'type="Node3D" parent="."]',
      'type="BoneAttachment3D" parent="Skeleton3D"]\nbone_idx = 2'
    );
    const child = nestedExternal.replace('bone_idx = 2', 'bone_name = "b4"');
    expect(posed(rig + seat + child).globalPose(4).origin).toEqual(position(-0.036603, 0.236603));
    expect(posed(rig + seat + child + driver).globalPose(4).origin).toEqual(position(0.4, 0));
  });

  it('writes from the modified bone of an external driver’s parent attachment', () => {
    const seat = '[node name="Holder" type="BoneAttachment3D" parent="Skeleton3D"]\nbone_idx = 4\n';
    const child = nestedExternal.replace('bone_idx = 2', 'bone_idx = 5');
    const tip = posed(rig + seat + child + modifier).globalPose(5);
    expect(tip.origin).toEqual(position(0.24641, -0.2));
    expect(tip.basis_x).toEqual(position(-1, 0));
  });

  const topRider = `[node name="Rider" type="BoneAttachment3D" parent="Holder"]
use_external_skeleton = true
external_skeleton = NodePath("../../Skeleton3D")
bone_idx = 2
top_level = true

[node name="Target" type="Node3D" parent="Holder/Rider"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0.5, 0.25, 0)
`;
  const movedRider = rig + driver + holder.replace('0.2, 0, 0)', '4, 3, 0)') + topRider;

  it('keeps a top-level external rider in world space under a translated holder', () => {
    const seat = runPass(seatBoneAttachments, liveTreeOfText(movedRider)).get('Root/Holder/Rider')!;
    expect(seat.localUnder(null).origin).toEqual(position(0.3, -0.1));
  });

  it('reads a modifier target below a rider on the written bone', () => {
    const copyNode = modifier
      .replace(
        'reference_bone_name = "b2"',
        'reference_type = 1\nsettings/0/reference_node = NodePath("../../Holder/Rider/Target")'
      )
      .replace('copy = 2', 'copy = 1')
      .replace('relative = true', 'relative = false');
    expect(posed(movedRider + copyNode).globalPose(4).origin).toEqual(position(0.8, 0.15));
  });

  it('runs the copy modifier on the rotation the driver wrote to its reference bone', () => {
    const turn = driver.replace(local, '0, -1, 0, 1, 0, 0, 0, 0, 1, 0.3, -0.1, 0');

    const pose = posed(rig + turn + modifier).globalPose(4);
    expect(pose.origin).toEqual(position(0.7, -0.1));
    expect(pose.basis_x).toEqual(position(-1, 0));
  });
});
