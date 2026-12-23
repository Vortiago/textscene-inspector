import { describe, expect, it } from 'vitest';
import { TscnParser } from '../../../parser/TscnParser';
import { liveTreeOf } from '../../../r3f/liveSceneTree';
import { contextOver } from '../../../r3f/liveSceneTree.testkit';
import { NO_PATCHES } from '../../../r3f/nodePatch';
import { modifierNodesOf, modifiersOf } from './sceneModifiers';
import './index';
import '../skeleton/copytransformmodifier3d/index';
import '../skeleton/copytransformmodifier3d/index.r3f';
import '../skeleton/physicalbonesimulator3d/index';
import '../skeleton/physicalbonesimulator3d/index.r3f';

const BODY = '[node name="Body" type="PhysicalBone3D" parent="Skeleton3D"]\nbone_name = "b0"\n';

function skeletonWith(children: string, skeletonProperties = '') {
  const main = new TscnParser().parse(`[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
bones/0/name = "b0"
${skeletonProperties}
${children}`);
  const tree = liveTreeOf(main.nodes, contextOver(main, {}));
  return { tree, skeleton: tree.at('Root/Skeleton3D')! };
}

describe('modifiersOf', () => {
  it('counts an inactive modifier that writes the pose as a pose writer', () => {
    const { tree, skeleton } = skeletonWith(
      '[node name="Copy" type="CopyTransformModifier3D" parent="Skeleton3D"]\nactive = false\n'
    );
    expect(modifiersOf(skeleton, tree, NO_PATCHES).hasPoseWriter).toBe(true);
  });

  // `Skeleton3D::setup_simulator`, `skeleton_3d.cpp:274-285`, `skeleton_3d.cpp:1152-1164`
  it('counts a simulator as a node in pass order but not as a pose writer', () => {
    const { tree, skeleton } = skeletonWith(
      '[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Skeleton3D"]\n'
    );
    const modifiers = modifiersOf(skeleton, tree, NO_PATCHES);
    expect(modifiers.nodes.map((node) => node.name)).toEqual(['Simulator']);
    expect(modifiers.hasPoseWriter).toBe(false);
  });

  it('names only the nodes that give an edit as editing, in pass order', () => {
    const { tree, skeleton } = skeletonWith(
      '[node name="Copy" type="CopyTransformModifier3D" parent="Skeleton3D"]\n' +
        '[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Skeleton3D"]\nactive = false\n'
    );
    const modifiers = modifiersOf(skeleton, tree, NO_PATCHES);
    expect(modifiers.nodes.map((node) => node.name)).toEqual(['Copy', 'Simulator']);
    expect(modifiers.editingNodes.map((node) => node.name)).toEqual(['Copy']);
  });

  it('reads no skeleton global for a pass that only reads the pose', () => {
    const { tree, skeleton } = skeletonWith(BODY);
    expect(modifiersOf(skeleton, tree, NO_PATCHES).skeletonGlobal).toBeNull();
  });

  it('runs no edit for a skeleton with no modifier and no body (edge case)', () => {
    const { tree, skeleton } = skeletonWith('');
    expect(modifiersOf(skeleton, tree, NO_PATCHES).edits).toEqual([]);
  });

  // skeleton_3d.cpp:1369-1375
  it('runs no edit for the own simulator while animate_physical_bones is off', () => {
    const { tree, skeleton } = skeletonWith(BODY, 'animate_physical_bones = false');
    expect(modifiersOf(skeleton, tree, NO_PATCHES).edits).toEqual([]);
  });
});

describe('modifierNodesOf', () => {
  it("adds the skeleton's own simulator last where a body stands straight under it", () => {
    const { tree, skeleton } = skeletonWith(
      BODY + '[node name="Copy" type="CopyTransformModifier3D" parent="Skeleton3D"]\n'
    );
    const paths = modifierNodesOf(skeleton, tree).map(({ link }) => link.path);
    expect(paths).toEqual(['Root/Skeleton3D/Copy', 'Root/Skeleton3D']);
  });

  // `Skeleton3D::setup_simulator`, `skeleton_3d.cpp:274-285`, `skeleton_3d.cpp:1369-1375`
  it('keeps the own simulator in pass order while animate_physical_bones is off', () => {
    const { tree, skeleton } = skeletonWith(BODY, 'animate_physical_bones = false');
    expect(modifierNodesOf(skeleton, tree).map(({ link }) => link.path)).toEqual(['Root/Skeleton3D']);
  });
});
