import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { shaderTextOf } from '../../../nodes/3d/testing/surfaceUniforms';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { animatedGlb } from '../../../resources/formats/glb/testing/animatedGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { seedGlbInstance } from '../../../resources/testing/seedGlbInstance';
import {
  drawnBoneGizmos,
  ENDS_PER_BONE,
  FIRST_AXIS_END,
  SELECTED_DEPTH_PULL,
} from '../../../nodes/3d/skeleton3d/boneGizmo.testkit';
import { mountWithPlayer, play, sceneRoot } from '../../testing/animationPlayback';
import { writePosedBox } from '../../../shaders/spatial/posedBox';
import { settleLoads } from '../../testing/settleLoads';
import { worldPosition } from './glbGraph.testkit';

import '../../nodes/index';

const FILE = 'res://model.glb';
const PLAYER = 'Root/Model/AnimationPlayer';

const LEG = [
  { name: 'Hip', translation: [0, 1, 0], children: [1] },
  { name: 'Knee', translation: [0, 2, 0], children: [2] },
  { name: 'Foot', translation: [0, 0, 1] },
  { name: 'Body', mesh: 0, skin: 0 },
];
const SKIN = { skins: [{ joints: [0, 1, 2] }] };
const SKELETON_AT_ROOT = nodesGlb(LEG, SKIN);
const SKELETON_IN_ARMATURE = nodesGlb([...LEG, { name: 'Armature', children: [0, 3] }], SKIN);

/** The first end of the second child of a bone, after the octahedron of the first and the root axes. */
const SECOND_BONE_START = FIRST_AXIS_END + 6;

interface Leg {
  data?: ArrayBuffer;
  /** The heading of the Skeleton3D and what follows it. */
  nodes?: string;
  selectedPath?: string;
  bake?: number;
  showGizmos?: boolean;
  clip?: THREE.KeyframeTrack;
}

async function mountLeg({
  data = SKELETON_AT_ROOT,
  nodes = '',
  selectedPath = PLAYER,
  bake,
  showGizmos,
  clip,
}: Leg) {
  const glb = await createGLBMesh(clip ? animatedGlb(data) : data, NO_SIDECAR);
  if (clip) glb.animations = [new THREE.AnimationClip('move', 1, [clip])];
  if (bake) applyRootScale(glb, { scale: bake, bake: true });
  const text = `[gd_scene format=3]
[ext_resource type="PackedScene" path="${FILE}" id="1"]
[node name="Root" type="Node3D"]
[node name="Model" parent="." instance=ExtResource("1")]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 5, 0, 0)
${nodes}`;
  const { renderer } = await mountWithPlayer(text, selectedPath, {
    showGizmos,
    seed: (fake) => seedGlbInstance(fake, FILE, glb),
  });
  await settleLoads();
  return renderer;
}

/** Where the gizmo draws the root axes of the bones that have a child, and of the last bone. */
function drawnOrigins(renderer: Awaited<ReturnType<typeof mountLeg>>) {
  const [gizmo] = drawnBoneGizmos(renderer);
  const hip = gizmo!.ends[FIRST_AXIS_END];
  const knee = gizmo!.ends[ENDS_PER_BONE + FIRST_AXIS_END];
  const foot = gizmo!.ends[ENDS_PER_BONE + FIRST_AXIS_END + 6];
  return { hip, knee, foot };
}

describe('the bone gizmo of a Skeleton3D in an instanced GLB', () => {
  it.each([
    ['at the GLB root', SKELETON_AT_ROOT],
    ['in an armature', SKELETON_IN_ARMATURE],
  ])('draws the bones of a skeleton %s', async (_, data) => {
    const renderer = await mountLeg({ data });
    expect(drawnBoneGizmos(renderer)).toHaveLength(1);
    expect(drawnOrigins(renderer)).toEqual({ hip: [5, 1, 0], knee: [5, 3, 0], foot: [5, 3, 1] });
  });

  it.each([
    ['at the GLB root', SKELETON_AT_ROOT],
    ['in an armature', SKELETON_IN_ARMATURE],
  ])('draws them at the size a baked root scale gives, %s', async (_, data) => {
    const renderer = await mountLeg({ data, bake: 2 });
    expect(drawnOrigins(renderer)).toEqual({ hip: [5, 2, 0], knee: [5, 6, 0], foot: [5, 6, 2] });
    const [gizmo] = drawnBoneGizmos(renderer);
    // A tenth of the thigh, which the bake makes 4 long.
    expect(gizmo!.ends[FIRST_AXIS_END + 1]).toEqual([5.4, 2, 0]);
  });

  it.each([undefined, 2])(
    'sorts on the box round the bones it draws, with a root scale of %s',
    async (bake) => {
      const [gizmo] = drawnBoneGizmos(await mountLeg({ bake }));
      const box = new THREE.Box3();
      expect(writePosedBox(gizmo!.lines, box)).toBe(true);
      const drawn = new THREE.Box3().setFromPoints(gizmo!.ends.map((end) => new THREE.Vector3(...end)));
      expect(box.min.distanceTo(drawn.min)).toBeCloseTo(0, 3);
      expect(box.max.distanceTo(drawn.max)).toBeCloseTo(0, 3);
    }
  );

  it('draws to a bone that the scene adds', async () => {
    const nodes = `[node name="Skeleton3D" parent="Model"]
bones/3/name = "Toe"
bones/3/parent = 2
bones/3/rest = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 2)
bones/3/position = Vector3(0, 0, 2)`;
    const [gizmo] = drawnBoneGizmos(await mountLeg({ nodes }));
    expect(gizmo!.ends.at(-2)).toEqual([5, 3, 3]);
  });

  it('follows a pose that the scene writes on the skeleton', async () => {
    const nodes = `[node name="Skeleton3D" parent="Model"]
bones/0/rotation = Quaternion(0, 0, 0.70710678, 0.70710678)`;
    const renderer = await mountLeg({ nodes });
    expect(drawnOrigins(renderer)).toEqual({ hip: [5, 1, 0], knee: [3, 1, 0], foot: [3, 1, 1] });
  });

  it('follows a bone that the scene gives a new parent', async () => {
    const renderer = await mountLeg({ nodes: '[node name="Skeleton3D" parent="Model"]\nbones/2/parent = 0' });
    const root = sceneRoot(renderer);
    root.updateMatrixWorld(true);
    const { ends } = drawnBoneGizmos(renderer)[0]!;
    // Foot is now the second child of Hip: its octahedron starts at Hip, and its axes close the gizmo.
    expect(ends[SECOND_BONE_START]).toEqual([5, 1, 0]);
    expect(ends.at(-2)).toEqual(worldPosition(root, 'Foot'));
  });

  it('leaves out the bones that the scene makes parents of each other', async () => {
    const nodes = '[node name="Skeleton3D" parent="Model"]\nbones/1/parent = 2';
    expect(drawnBoneGizmos(await mountLeg({ nodes }))).toHaveLength(0);
    const data = nodesGlb([...LEG.slice(0, 2), { ...LEG[2]!, children: [4] }, LEG[3]!, { name: 'Toe' }], {
      skins: [{ joints: [0, 1, 2, 4] }],
    });
    const cycle = '[node name="Skeleton3D" parent="Model"]\nbones/2/parent = 3';
    expect(drawnBoneGizmos(await mountLeg({ data, nodes: cycle }))[0]!.ends).toHaveLength(ENDS_PER_BONE);
  });

  it('draws a joint of no scale at its own place', async () => {
    const foot = { name: 'Foot', translation: [0, 0, 1], scale: [0, 0, 0] };
    const data = nodesGlb([LEG[0]!, LEG[1]!, foot, LEG[3]!], SKIN);
    expect(drawnOrigins(await mountLeg({ data })).foot).toEqual([5, 3, 1]);
  });

  it('draws nothing while the Gizmos toggle is off', async () => {
    expect(drawnBoneGizmos(await mountLeg({ showGizmos: false }))).toHaveLength(0);
  });

  it('follows the clip that the imported player plays', async () => {
    const clip = new THREE.VectorKeyframeTrack('Knee.position', [0, 1], [0, 2, 0, 4, 2, 0]);
    const renderer = await mountLeg({ clip });
    await play();
    await ReactThreeTestRenderer.act(async () => void (await renderer.advanceFrames(1, 0.5)));
    expect(drawnOrigins(renderer)).toEqual({ hip: [5, 1, 0], knee: [7, 3, 0], foot: [7, 3, 1] });
  });

  it('takes the selected look for the skeleton alone', async () => {
    const lookWith = async (selectedPath: string) => {
      const [gizmo] = drawnBoneGizmos(await mountLeg({ selectedPath }));
      return shaderTextOf(gizmo!.material);
    };
    expect(await lookWith('Root/Model/Skeleton3D')).toContain(SELECTED_DEPTH_PULL);
    expect(await lookWith('Root/Model')).not.toContain(SELECTED_DEPTH_PULL);
  });
});
