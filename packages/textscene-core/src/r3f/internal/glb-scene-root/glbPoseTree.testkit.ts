import { fileBytes } from '@textscene/dev-kit';
import { join } from 'node:path';
import { fixturesDir } from '../../../parser/testing/parserKit';
import { TscnParser } from '../../../parser/TscnParser';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { AS_BONES } from '../../../resources/formats/glb/testing/noSidecar';
import { synthesiseGLBScene } from '../../../resources/processors/createSceneProcessor';
import { LiveTree, liveTreeOf } from '../../liveSceneTree';
import { contextOver } from '../../liveSceneTree.testkit';

export function skeletonGlb() {
  return createGLBMesh(fileBytes(join(fixturesDir(), 'meshes', 'unit-glb-skeleton-bones.glb')), AS_BONES);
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
