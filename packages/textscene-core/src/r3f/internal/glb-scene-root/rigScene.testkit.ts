import { fileBytes } from '@textscene/dev-kit';
import { join } from 'node:path';
import { fixturesDir, translated } from '../../../parser/testing/parserKit';
import { TscnParser } from '../../../parser/TscnParser';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { AS_BONES, NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { synthesiseGLBScene } from '../../../resources/glbRoot';
import { LiveTree, liveTreeOf } from '../../liveSceneTree';
import { contextOver } from '../../liveSceneTree.testkit';

const skeletonBytes = () => fileBytes(join(fixturesDir(), 'meshes', 'unit-glb-skeleton-bones.glb'));

export function skeletonGlb() {
  return createGLBMesh(skeletonBytes(), AS_BONES);
}

/** {@link skeletonGlb} with an imported AnimationPlayer. A test gives it its clips. */
export function animatedSkeletonGlb() {
  return createGLBMesh(animatedGlb(skeletonBytes()), AS_BONES);
}

export async function rigScene(text: string, source?: Awaited<ReturnType<typeof skeletonGlb>>) {
  const glb = source ?? (await skeletonGlb());
  const file = 'res://model.glb';
  const main = new TscnParser().parse(`[gd_scene format=3]
[ext_resource type="PackedScene" path="${file}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
${text}`);
  return {
    tree: liveTreeOf(main.nodes, contextOver(main, { [file]: synthesiseGLBScene(file) }, { [file]: glb })),
    glb,
  };
}

export function afterLayoutWalk(tree: LiveTree) {
  new LiveTree(tree.roots, { ...tree.ctx, glbCache: undefined }).at('Root/Model');
  return new LiveTree(tree.roots, tree.ctx);
}

export const renamedAttachmentGlb = (name: string, x = 0) =>
  createGLBMesh(
    nodesGlb(
      [
        { name: 'Armature', children: [1, 2] },
        { name, translation: [x, 0, 0], children: [3] },
        { name: 'Body', mesh: 0, skin: 0 },
        { name: 'Sword', mesh: 0 },
      ],
      { skins: [{ joints: [1] }] }
    ),
    { ...NO_SIDECAR, importOptions: { ...NO_SIDECAR.importOptions, namingVersion: 1 } }
  );

export const attachedRig = `[node name="Rig" type="Skeleton3D" parent="Model/Armature/Skeleton3D/Sword"]
transform = ${translated(3, 0, 0)}
bones/0/name = "Pivot"
bones/1/name = "Other"
[node name="Drive" type="BoneAttachment3D" parent="Model/Armature/Skeleton3D/Sword/Rig"]
bone_idx = 1
override_pose = true
[node name="Flag" type="BoneAttachment3D" parent="Model/Armature/Skeleton3D/Sword/Rig"]
bone_idx = 0
[node name="Marker" type="Node3D" parent="Model/Armature/Skeleton3D/Sword/Rig/Flag"]
transform = ${translated(1, 0, 0)}
`;
