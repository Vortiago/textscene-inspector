/**
 * The patches of the live scene passes: the RemoteTransform pass runs before the CSGPolygon3D pass,
 * a load that leaves a result as it was hands back the same patch, and a mesh that draws behind its
 * node keeps that lag out of its property values.
 */

import { describe, expect, it } from 'vitest';
import type { Transform3D } from '../godot/math/transform3d';
import type { NodePatch } from './nodePatch';
import { TscnParser } from '../parser/TscnParser';
import { liveTreeOf } from './liveSceneTree';
import { contextOver, liveTreeOfText, runPass, treeSnapshot } from './liveSceneTree.testkit';
import { liveCarriedTargets, liveDrawnPatches, liveNodePatches } from './liveNodePatches';
import type { CSGPolygon3DResolvedPath } from '../nodes/3d/csg/csgpolygon3d/types';
import '../nodes/3d/csg/csgpolygon3d/index';
import '../nodes/3d/remotetransform3d/index';
import '../nodes/paths/path3d/index';
import '../nodes/3d/meshinstance3d/index';
import '../nodes/3d/skeleton/boneattachment3d/index';
import '../nodes/3d/skeleton3d/index';

const SCENE = `[gd_scene load_steps=2 format=3]
[sub_resource type="Curve3D" id="Curve3D_road"]
_data = {
"points": PackedVector3Array(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -4),
"tilts": PackedFloat32Array(0, 0)
}
point_count = 2
[node name="Root" type="Node3D"]
[node name="Poly" type="CSGPolygon3D" parent="."]
mode = 2
path_node = NodePath("../Track")
path_local = false
[node name="Track" type="Path3D" parent="."]
curve = SubResource("Curve3D_road")
[node name="Relay" type="RemoteTransform3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 9, 0)
remote_path = NodePath("../Track")
`;

/**
 * A relay cycle whose box sits in HolderA. Godot 4.6.3 moved HolderA to x 2883 by the harness frame
 * at the default physics clock, and drew the box at x 2881, two pushes behind its node.
 */
const CYCLE = `[gd_scene load_steps=2 format=3]
[sub_resource type="BoxMesh" id="Box"]
[node name="Root" type="Node3D"]
[node name="HolderA" type="Node3D" parent="."]
[node name="Box" type="MeshInstance3D" parent="HolderA"]
mesh = SubResource("Box")
[node name="RelayA" type="RemoteTransform3D" parent="HolderA"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)
remote_path = NodePath("../../HolderB")
[node name="HolderB" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 3)
[node name="RelayB" type="RemoteTransform3D" parent="HolderB"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0)
remote_path = NodePath("../../HolderA")
`;

/** `Driver` poses the one bone of `Rig` at x 3, and `Follower` rides that bone. */
const DRIVEN_TRACK = `[node name="Rig" type="Skeleton3D" parent="."]
bones/0/name = "Arm"
[node name="Driver" type="BoneAttachment3D" parent="Rig"]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
bone_name = "Arm"
bone_idx = 0
override_pose = true
[node name="Follower" type="BoneAttachment3D" parent="Rig"]
bone_name = "Arm"
bone_idx = 0
[node name="Track" type="Path3D" parent="Rig/Follower"]
curve = SubResource("Curve3D_road")
`;

const originX = (patch: NodePatch | undefined): number | undefined =>
  (patch?.transform as Transform3D | undefined)?.origin.x;

describe('liveNodePatches', () => {
  it('runs the RemoteTransform pass before the path pass, which reads where the Path3D ended up', () => {
    const patches = runPass(liveNodePatches, liveTreeOfText(SCENE));

    expect(patches.get('Root/Track')).toHaveProperty('transform');
    const resolved = patches.get('Root/Poly')!.resolvedPath as CSGPolygon3DResolvedPath;
    expect(resolved.baseTransform!.origin.y).toBeCloseTo(9, 5);
  });

  it('sweeps a path below the attachment another attachment drives', () => {
    const tree = liveTreeOfText(
      SCENE.replace(/\[node name="Track"[^]*/, DRIVEN_TRACK).replace('../Track', '../Rig/Follower/Track')
    );
    const resolved = runPass(liveNodePatches, tree).get('Root/Poly')
      ?.resolvedPath as CSGPolygon3DResolvedPath;
    expect(resolved.baseTransform?.origin.x).toBe(3);
  });

  it('hands back the same patch while a later tree leaves its content as it was', () => {
    // Two trees over one parse: a later load hands the same nodes to a new tree.
    const main = new TscnParser().parse(SCENE);
    const first = runPass(liveNodePatches, liveTreeOf(main.nodes, contextOver(main, {})));
    const second = runPass(liveNodePatches, liveTreeOf(main.nodes, contextOver(main, {})));

    expect(second.get('Root/Track')).toBe(first.get('Root/Track'));
    expect(second.get('Root/Poly')).toBe(first.get('Root/Poly'));
  });

  it('keeps a mesh that draws behind its node at its own transform', () => {
    const patches = runPass(liveNodePatches, liveTreeOfText(CYCLE));

    expect(originX(patches.get('Root/HolderA'))).toBeCloseTo(2883, 3);
    expect(patches.has('Root/HolderA/Box')).toBe(false);
  });

  it('hands back a new patch once the relay moves', () => {
    const before = runPass(liveNodePatches, liveTreeOfText(SCENE)).get('Root/Track');
    const after = runPass(liveNodePatches, liveTreeOfText(SCENE.replace('1, 0, 9, 0)', '1, 0, 8, 0)'))).get(
      'Root/Track'
    );

    expect(after).not.toBe(before);
    expect(after).not.toEqual(before);
  });
});

describe('liveDrawnPatches', () => {
  it('moves a mesh that draws behind its node to where Godot draws it', () => {
    const patches = runPass(liveDrawnPatches, liveTreeOfText(CYCLE));
    expect(originX(patches.get('Root/HolderA'))).toBeCloseTo(2883, 3);
    expect(patches.has('Root/HolderA/Box')).toBe(true);
  });

  it('is the patches of the nodes where every mesh draws at its node', () => {
    const tree = liveTreeOfText(SCENE);
    expect(runPass(liveDrawnPatches, tree)).toEqual(runPass(liveNodePatches, tree));
  });

  it('holds nothing for a scene that no pass drives', () => {
    const still = '[gd_scene format=3]\n[node name="Root" type="Node3D"]\n';
    expect(runPass(liveDrawnPatches, liveTreeOfText(still)).size).toBe(0);
  });
});

describe('liveCarriedTargets', () => {
  /** A relay below the attachment of a bone, in a rig that `Driver` poses. */
  const RIDER = `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Target" type="Node3D" parent="."]
${DRIVEN_TRACK.replace(/\[node name="Track"[^]*/, '')}[node name="Relay" type="RemoteTransform3D" parent="Rig/Follower"]
remote_path = NodePath("../../../Target")
`;
  const targetsOf = (text: string) => {
    const tree = liveTreeOfText(text);
    return [...liveCarriedTargets(tree, treeSnapshot(tree))];
  };

  it('names the node that a relay on a bone moves', () => {
    expect(targetsOf(RIDER)).toEqual(['Root/Target']);
  });

  it('leaves out the target of a relay that no bone carries', () => {
    expect(targetsOf(SCENE)).toEqual([]);
  });

  it('leaves out a relay whose path names no node', () => {
    expect(targetsOf(RIDER.replace('../../../Target', '../../../Nowhere'))).toEqual([]);
  });
});
