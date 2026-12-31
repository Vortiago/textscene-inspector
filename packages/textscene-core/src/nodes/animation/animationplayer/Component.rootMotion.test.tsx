import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  bindForAnotherMixer,
  mountWithPlayer,
  objectAt,
  play,
  sceneRoot,
  withoutTargetAt,
} from '../../../r3f/testing/animationPlayback';
import { animatedSkeletonGlb } from '../../../r3f/internal/glb-scene-root/rigScene.testkit';
import { synthesiseGLBScene } from '../../../resources/glbRoot';
import { ribbonBonesText, ribbonScene } from '../../3d/testing/skinnedRibbon.testkit';
import { instanceAs } from '../../3d/testing/reactThreeTestInstance';

const PLAYER = 'Root/AnimationPlayer';
const TREE = 'Root/AnimationTree';
const GLB_PATH = 'res://rig.glb';

const TREE_ROOT = `[sub_resource type="AnimationNodeAnimation" id="Walk"]
animation = &"walk"
[sub_resource type="AnimationNodeBlendTree" id="Blend"]
nodes/walk/node = SubResource("Walk")
node_connections = [&"output", 0, &"walk"]
`;

const rootMotion = (path: string | null) =>
  path === null ? '' : `root_motion_track = NodePath("${path}")\n`;

const treeNode = (player: string, rootMotionTrack: string | null) => `
[node name="AnimationTree" type="AnimationTree" parent="."]
tree_root = SubResource("Blend")
anim_player = NodePath("../${player}")
${rootMotion(rootMotionTrack)}`;

/** Each `[type, path, end]` runs from zeros, or from a zero turn, to `end` in one second. */
function walkClip(...tracks: [type: string, path: string, end: string][]): string {
  const start = (type: string) => (type === 'rotation_3d' ? '0, 0, 0, 1' : '0, 0, 0');
  const body = tracks.map(
    ([type, path, end], i) => `tracks/${i}/type = "${type}"
tracks/${i}/path = NodePath("${path}")
tracks/${i}/interp = 1
tracks/${i}/keys = PackedFloat32Array(0, 1, ${start(type)}, 1, 1, ${end})
`
  );
  return `[sub_resource type="Animation" id="Clip"]
length = 1.0
${body.join('')}
[sub_resource type="AnimationLibrary" id="Lib"]
_data = {
&"walk": SubResource("Clip")
}
`;
}

const WALK = walkClip(['position_3d', 'Box', '10, 0, 0'], ['position_3d', 'Box/Lid', '0, 4, 0']);

interface Mixers {
  player?: string | null;
  tree?: string | null;
}

/** A Box at x 3 that holds a Lid, under a player and a tree with the root motion track of each. */
const boxScene = ({ player = null, tree = null }: Mixers) => `[gd_scene format=3]
${TREE_ROOT}${WALK}
[node name="Root" type="Node3D"]
[node name="Box" type="Node3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 1, 0, 0, 0, 1, 3, 0, 0)
[node name="Lid" type="Node3D" parent="Box"]
[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
libraries/ = SubResource("Lib")
${rootMotion(player)}${treeNode('AnimationPlayer', tree)}`;

type Seed = NonNullable<Parameters<typeof mountWithPlayer>[2]>['seed'];

async function halfwayUnder(scene: string, mixer: string, seed?: Seed) {
  const { renderer } = await mountWithPlayer(scene, mixer, { withTree: true, seed });
  await play();
  await renderer.advanceFrames(1, 0.5);
  return sceneRoot(renderer);
}

/** The bone matrices of the one skinned mesh of `scene`. */
async function skinHalfway(scene: string): Promise<number[]> {
  const { renderer } = await mountWithPlayer(scene, PLAYER);
  await play();
  await renderer.advanceFrames(1, 0.5);
  const mesh = instanceAs<THREE.SkinnedMesh>(renderer.scene.findByType('SkinnedMesh'));
  return Array.from(mesh.skeleton.boneMatrices!);
}

const boxHalfwayUnder = async (mixer: string, mixers: Mixers) =>
  objectAt(await halfwayUnder(boxScene(mixers), mixer), 'Box').position.x;

describe('root_motion_track of an AnimationPlayer', () => {
  it('holds the node it names at its authored place', async () => {
    expect(await boxHalfwayUnder(PLAYER, { player: 'Box' })).toBe(3);
  });

  it('moves the node where no track has the path', async () => {
    expect(await boxHalfwayUnder(PLAYER, { player: './Box' })).toBeCloseTo(5);
  });

  it('plays the track of a child of the node', async () => {
    const root = await halfwayUnder(boxScene({ player: 'Box' }), PLAYER);
    expect(objectAt(root, 'Lid').position.y).toBeCloseTo(2);
  });

  it('holds the bone it names and turns another bone of the Skeleton3D', async () => {
    const quarterTurn = '0, 0, 0.707107, 0.707107';
    const scene = ribbonScene({
      bones: ribbonBonesText(),
      extra: walkClip(
        ['rotation_3d', 'Skeleton3D:b1', quarterTurn],
        ['rotation_3d', 'Skeleton3D:b4', quarterTurn]
      ),
      extraNodes: `[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
libraries/ = SubResource("Lib")
${rootMotion('Skeleton3D:b1')}`,
    });
    const halfTurnedB4 = ribbonScene({
      bones: ribbonBonesText(6, { 4: 'Quaternion(0, 0, 0.382683, 0.92388)' }),
    });
    expect(await skinHalfway(scene)).toEqual(
      (await skinHalfway(halfTurnedB4)).map((value) => expect.closeTo(value, 5))
    );
  });
});

describe('root_motion_track of an AnimationTree', () => {
  it('holds a node that its AnimationPlayer moves', async () => {
    expect(await boxHalfwayUnder(TREE, { tree: 'Box' })).toBe(3);
  });

  it('is not the one of its AnimationPlayer', async () => {
    expect(await boxHalfwayUnder(TREE, { player: 'Box' })).toBeCloseTo(5);
  });

  it('holds nothing under the AnimationPlayer', async () => {
    expect(await boxHalfwayUnder(PLAYER, { tree: 'Box' })).toBeCloseTo(5);
  });
});

describe('a relay whose target the clip of an AnimationPlayer moves', () => {
  const scene = ribbonScene({
    bones: ribbonBonesText(),
    extra: walkClip(
      ['position_3d', 'Target', '10, 0, 0'],
      ['rotation_3d', 'Skeleton3D:b0', '0, 0, 0.707107, 0.707107']
    ),
    extraNodes: `[node name="Target" type="Node3D" parent="."]
[node name="Seat" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 0
[node name="Relay" type="RemoteTransform3D" parent="Skeleton3D/Seat"]
remote_path = NodePath("../../../Target")
update_position = false
[node name="Driver" type="BoneAttachment3D" parent="Skeleton3D"]
bone_idx = 5
override_pose = true
[node name="AnimationPlayer" type="AnimationPlayer" parent="."]
libraries/ = SubResource("Lib")
`,
  });

  async function targetHalfwayAfter(otherBind: () => Promise<void>) {
    const { renderer } = await mountWithPlayer(scene, PLAYER, { withTree: true });
    await otherBind();
    await play();
    await renderer.advanceFrames(2, 0.25);
    return objectAt(sceneRoot(renderer), 'Target').position.x;
  }

  it('keeps the place of the clip after another mixer binds with the target as its root motion', async () => {
    expect(await targetHalfwayAfter(() => bindForAnotherMixer('Target'))).toBeCloseTo(5);
  });

  it('keeps the place of the clip after another mixer binds without the target', async () => {
    const otherBind = () => withoutTargetAt('Root/Target', () => bindForAnotherMixer(''));
    expect(await targetHalfwayAfter(otherBind)).toBeCloseTo(5);
  });
});

describe('root_motion_track over the clips of an instanced GLB', () => {
  /** Hip moves along x to 10, and Sword to 4. */
  async function walkingGlb() {
    const glb = await animatedSkeletonGlb();
    const slide = (name: string, x: number) =>
      new THREE.VectorKeyframeTrack(`${name}.position`, [0, 1], [0, 0, 0, x, 0, 0]);
    glb.animations = [new THREE.AnimationClip('walk', 1, [slide('Hip', 10), slide('Sword', 4)])];
    return glb;
  }

  interface Rigged extends Mixers {
    nodes?: string;
  }

  const rigScene = ({ player = null, tree = null, nodes = '' }: Rigged) => `[gd_scene format=3]
[ext_resource type="PackedScene" path="${GLB_PATH}" id="rig"]
${TREE_ROOT}
[node name="Root" type="Node3D"]
[node name="Rig" parent="." instance=ExtResource("rig")]
[node name="AnimationPlayer" parent="Rig" index="1"]
${rootMotion(player)}${nodes}${treeNode('Rig/AnimationPlayer', tree)}`;

  async function bonesHalfway(mixer: string, rigged: Rigged) {
    const glb = await walkingGlb();
    const root = await halfwayUnder(rigScene(rigged), mixer, (fake) => {
      fake.scenes.seed(GLB_PATH, synthesiseGLBScene(GLB_PATH));
      fake.glbMeshes.seed(GLB_PATH, glb);
    });
    // The mesh Sword hangs on the joint that Godot makes of its glTF node.
    return { hip: objectAt(root, 'Hip').position.x, sword: objectAt(root, 'Sword').parent!.position.x };
  }

  it('moves both bones without one', async () => {
    expect(await bonesHalfway(TREE, {})).toEqual({ hip: 5, sword: 2 });
  });

  it('holds the bone that an AnimationTree names at its rest', async () => {
    expect(await bonesHalfway(TREE, { tree: 'Skeleton3D:Hip' })).toEqual({ hip: 0, sword: 2 });
  });

  it('holds the bone that the instancing scene names on the imported AnimationPlayer', async () => {
    const player = 'Root/Rig/AnimationPlayer';
    expect(await bonesHalfway(player, { player: 'Skeleton3D:Hip' })).toEqual({ hip: 0, sword: 2 });
  });

  it('holds the bone under a skeleton modifier', async () => {
    const nodes = `[node name="Limit" type="LimitAngularVelocityModifier3D" parent="Rig/Skeleton3D"]\n`;
    expect(await bonesHalfway(TREE, { tree: 'Skeleton3D:Hip', nodes })).toEqual({ hip: 0, sword: 2 });
  });
});
