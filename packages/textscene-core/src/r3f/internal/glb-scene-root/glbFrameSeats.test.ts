import { it, expect } from 'vitest';
import { LiveTree } from '../../liveSceneTree';
import { runPass, treeSnapshot } from '../../liveSceneTree.testkit';
import { glbFrameSeats, standaloneSeats } from './glbFrameSeats';
import { afterLayoutWalk, rigScene, skeletonGlb } from './glbPoseTree.testkit';
import { sceneAttachments } from '../../liveNodePatches';
import { godotJoint } from '../../../resources/formats/glb/godotNodes';
import '../../../nodes/3d/skeleton/copytransformmodifier3d/index.r3f';

const sword = 'Skeleton3D/Sword';
const key = 'Root/Model/' + sword;

it('keeps a modified joint attached when a capture was not written by a relay', async () => {
  const { tree } = await rigScene(`[node name="Sword" parent="Model/Skeleton3D"]
bone_idx = 1
[node name="Copy" type="CopyTransformModifier3D" parent="Model/Skeleton3D"]
setting_count = 1
settings/0/apply_bone_name = "Hip"
settings/0/reference_bone_name = "Sword"
settings/0/copy = 1
settings/0/axes = 7
settings/0/relative = false`);
  expect(sceneAttachments(tree, treeSnapshot(tree)).updates?.seats.has(key)).toBe(true);
  expect(runPass(glbFrameSeats, tree).get('Root/Model')?.seats.get(sword)?.bone).toBe(1);
});

it('ignores a relay to a frame missing its imported joint', async () => {
  const glb = await skeletonGlb();
  const object = glb.getObjectByName('Sword')!;
  expect(godotJoint(object)).toBeDefined();
  delete object.userData.textsceneGodot.joint;
  const { tree } = await rigScene(
    `[node name="Relay" type="RemoteTransform3D" parent="."]
remote_path = NodePath("../Model/Skeleton3D/Sword")
transform = Transform3D(1,0,0,0,1,0,0,0,1,9,0,0)`,
    glb
  );
  expect(runPass(glbFrameSeats, tree).get('Root/Model')?.seats.has(sword)).toBe(false);
});

it.each([
  [1, 1],
  [99, 2],
  [-1, 2],
])('seats an isolated clone with index %s', async (index, bone) => {
  const glb = await skeletonGlb();
  const result = standaloneSeats(glb, [
    {
      name: 'Sword',
      instanceSubPath: 'Skeleton3D',
      type: '',
      rawProperties: { bone_idx: String(index) },
      overridesExistingNode: true,
      properties: {},
      children: [],
    },
  ]);
  expect(result.seats.get(sword)?.bone).toBe(bone);
});

it('distinguishes a deliberate relay write even if it equals the file pose', async () => {
  const { tree } = await rigScene(`[node name="Relay" type="RemoteTransform3D" parent="."]
remote_path = NodePath("../Model/Skeleton3D/Sword")
transform = Transform3D(1,0,0,0,1,0,0,0,1,1.5,0.5,0)`);
  expect(runPass(glbFrameSeats, tree).get('Root/Model')?.seats.get(sword)?.bone).toBe(-1);
});

it.each([
  ['empty', ''],
  ['edited', '[node name="Skeleton3D" parent="Model"]\nbones/1/position = Vector3(1,2,3)'],
])('keeps %s frame results across an intervening walk without the GLB', async (_, edits) => {
  const { tree } = await rigScene(edits);
  const path = 'Root/Model';
  const before = runPass(glbFrameSeats, tree).get(path);
  expect(before).toBeDefined();
  const next = afterLayoutWalk(tree);
  expect(runPass(glbFrameSeats, next).get(path)).toBe(before);
});

it('keeps edited frames of a nested GLB across a layout walk', async () => {
  const { tree } = await rigScene(`[node name="Inner" parent="Model/Skeleton3D" instance=ExtResource("1")]
[node name="Sword" parent="Model/Skeleton3D/Inner/Skeleton3D"]
bone_idx = 1`);
  const path = 'Root/Model/Skeleton3D/Inner';
  const before = runPass(glbFrameSeats, tree).get(path);
  expect(before?.seats.get(sword)?.bone).toBe(1);
  expect(runPass(glbFrameSeats, afterLayoutWalk(tree)).get(path)).toBe(before);
});

it('keeps an equal edited result even when reloading the GLB rebuilds the projection', async () => {
  const { tree } = await rigScene(`[node name="Sword" parent="Model/Skeleton3D"]
bone_idx = 1`);
  const path = 'Root/Model';
  const before = runPass(glbFrameSeats, tree).get(path);
  expect(before?.seats.get(sword)?.bone).toBe(1);
  const glb = await skeletonGlb();
  const next = new LiveTree(tree.roots, { ...tree.ctx, glbCache: { getCached: () => glb } });
  expect(runPass(glbFrameSeats, next).get(path)).toBe(before);
});
