import { describe, expect, it, onTestFinished } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { parseTscnContent } from '../../../scene/parseScene';
import { DispatchedScene } from '../../../r3f/testing/DispatchedScene';
import { InsideLockedInstance } from '../../../r3f/testing/GizmoScene';
import {
  describeGizmoToggle,
  describeSelectionBox,
  type GizmoNodeCase,
} from '../../../r3f/testing/gizmoContract';
import { settleLoads } from '../../../r3f/testing/settleLoads';
import { loaderServing } from '../../../resources/testing/servingResourceLoader';
import { ribbonBonesText } from '../testing/skinnedRibbon.testkit';
import { albedoHex, shaderTextOf } from '../testing/surfaceUniforms';
import { drawnBoneGizmos, ENDS_PER_BONE, FIRST_AXIS_END, SELECTED_DEPTH_PULL } from './boneGizmo.testkit';
import '../../../r3f/nodes/index';

const skeletonPath = 'Root/Skeleton3D';

interface Place {
  selectedPath?: string | null;
  showGizmos?: boolean;
  instantiated?: boolean;
}

function sceneText(bones: string): string {
  return `[gd_scene format=3]
[node name="Root" type="Node3D"]
[node name="Other" type="Node3D" parent="."]
[node name="Skeleton3D" type="Skeleton3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
${bones}`;
}

async function mount(bones: string, { selectedPath = null, showGizmos = true, instantiated }: Place = {}) {
  const { sceneGraph, error } = parseTscnContent(sceneText(bones), 'res://main.tscn');
  if (!sceneGraph) throw new Error(`expected a scene, got ${error}`);
  const renderer = await ReactThreeTestRenderer.create(
    <DispatchedScene
      sceneGraph={sceneGraph}
      loader={loaderServing({})}
      selectedPath={selectedPath}
      showGizmos={showGizmos}
      around={(nodes) => (instantiated ? <InsideLockedInstance>{nodes}</InsideLockedInstance> : nodes)}
    />
  );
  onTestFinished(() => renderer.unmount());
  await settleLoads();
  return renderer;
}

const CHAIN = ribbonBonesText();

async function gizmoMaterial(place: Place) {
  const [gizmo] = drawnBoneGizmos(await mount(CHAIN, place));
  return gizmo!.material;
}

const skeletonCase: GizmoNodeCase = {
  nodePath: skeletonPath,
  drawnFor: 'every-node',
  mount: (place) => mount(CHAIN, place),
};
describeGizmoToggle('<Skeleton3D>', skeletonCase);
describeSelectionBox('<Skeleton3D>', skeletonCase, null);

describe('<Skeleton3D> bone gizmo', () => {
  it('draws the bones at their pose, not at their rest', async () => {
    const [gizmo] = drawnBoneGizmos(await mount(CHAIN));
    const axisRoot = (bone: number) => gizmo!.ends[bone * ENDS_PER_BONE + FIRST_AXIS_END];
    expect(gizmo!.ends).toHaveLength(5 * ENDS_PER_BONE);
    expect(axisRoot(2)).toEqual([3, 0.1, 0]);
    // Bone 2 turns 60 degrees about z, so bone 3 hangs 0.2 along that turn.
    expect(axisRoot(3)).toEqual([3.1732, 0, 0]);
  });

  it('draws nothing for a skeleton whose bones have no child', async () => {
    expect(drawnBoneGizmos(await mount(ribbonBonesText(1)))).toHaveLength(0);
    expect(drawnBoneGizmos(await mount(''))).toHaveLength(0);
  });

  it('keeps its colour inside an instance the scene does not own', async () => {
    expect(albedoHex(await gizmoMaterial({ instantiated: true }))).toBe('ffcc66');
  });

  it('takes the selected look with its node', async () => {
    const material = await gizmoMaterial({ selectedPath: skeletonPath });
    expect(shaderTextOf(material)).toContain(SELECTED_DEPTH_PULL);
  });
});
