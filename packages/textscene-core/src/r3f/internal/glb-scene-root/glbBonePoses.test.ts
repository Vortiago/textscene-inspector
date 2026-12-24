import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import { createGLBMesh, cloneWithMaterials } from '../../../resources/formats/glb/glbProcessing';
import { AS_BONES, NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { declaredPoses, declaredTracks } from '../../animation/declaredPose';
import { degToRad, radToDeg } from '../../../godot/math/math';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { bindClip } from '../../animation/trackTargets';
import { snapshotPose, restoreSnapshot, subtreeObjects } from '../../animation/poseSnapshot';
import type { Transform3D } from '../../../godot/math/transform3d';
import { BonePoses, ModifierPlayback } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { posedSkeletonOf } from '../../../nodes/3d/skeleton3d/skeletonBindings';
import { liveNodePatches } from '../../liveNodePatches';
import { newPushStore } from '../../contexts/pushStore.testkit';
import type { BoneTransport } from '../../../nodes/3d/skeleton3d/poseSample';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { mixerOutputs, releaseStoppedMixerOutputs } from '../../animation/mixerOutputs';
import { ClipBinding, standOn } from '../../animation/clipPlayback/clipBinding';
import {
  clipTargets,
  prepareGlbJoints,
  bindGlbJoints,
  writeGlbBonePoses,
  move as moveAttachment,
} from './glbBonePoses';
import { WorldTransforms } from '../../sceneCull/worldTransforms';
import { overrideGlb, worldVertex } from './glbGraph.testkit';
import { flattenGlbObjects } from './glbHierarchy';
import { findGlbFrame } from './glbPathLookup';
import { rigScene } from './rigScene.testkit';
import { runPass, treeSnapshot } from '../../liveSceneTree.testkit';
import { PosePlace } from '../../animation/posePlace';
import { playbackFrames } from '../../../nodes/3d/skeleton/boneattachment3d/attachmentPlayback';
import { newPlace } from '../../animation/posePlace.testkit';
import '../../../nodes/3d/skeleton/physicalbonesimulator3d/index';
import '../../../nodes/3d/skeleton/physicalbonesimulator3d/index.r3f';

it('tracks a new child of an attachment after restoring its original bone and sibling order', () => {
  const attachment = new THREE.Group();
  const sibling = new THREE.Group();
  const bone = new THREE.Bone().add(attachment, sibling);
  bone.position.x = 5;
  const other = new THREE.Bone();
  const scene = new THREE.Scene().add(bone, other);
  const transforms = new WorldTransforms(scene);
  transforms.update();
  const undo: (() => void)[] = [];
  moveAttachment(attachment, other, undo);
  transforms.update();
  undo[0]!();
  transforms.update();
  expect(bone.children[0]).toBe(attachment);
  const child = new THREE.Mesh();
  child.position.x = 2;
  attachment.add(child);
  transforms.update();
  expect(transforms.drawables).toEqual([child]);
  expect(new THREE.Vector3().setFromMatrixPosition(child.matrixWorld).x).toBe(7);
  expect(transforms.update()).toBe(0);
});

const pose = (rawProperties: Record<string, string>) => ({
  type: '',
  name: 'Skeleton3D',
  rawProperties,
  properties: {},
  children: [],
  overridesExistingNode: true,
});
const move = pose({ 'bones/2/position': 'Vector3(3,0,0)' });
const path = 'Model/Skeleton3D/Sword/Sword';
const SIMULATOR = `[node name="Simulator" type="PhysicalBoneSimulator3D" parent="Model/Skeleton3D"]
[node name="Body" type="PhysicalBone3D" parent="Model/Skeleton3D/Simulator"]
bone_name = "Hip"
`;

async function rig() {
  const glb = nodesGlb(
    [
      { name: 'Armature', translation: [1, 0, 0], children: [1] },
      { name: 'Hip', translation: [2, 0, 0], children: [2] },
      { name: 'Sword', translation: [4, 0, 0], mesh: 0 },
    ],
    { skins: [{ joints: [1] }] }
  );
  const source = await createGLBMesh(glb, AS_BONES);
  const track = new THREE.VectorKeyframeTrack('Sword.position', [0, 1], [0, 0, 0, 10, 0, 0]);
  source.animations = [new THREE.AnimationClip('swing', 1, [track])];
  const root = cloneWithMaterials(source);
  const sword = root.getObjectByName('Sword')!;
  return { source, root, sword, x: () => sword.getWorldPosition(new THREE.Vector3()).x };
}

function firstBoundClip(root: THREE.Object3D) {
  return prepareGlbJoints(flattenGlbObjects(root)).bindClips(root.animations)[0]!;
}

function play(root: THREE.Object3D, clip: THREE.AnimationClip, time = 0.5) {
  const snapshot = snapshotPose(subtreeObjects(root));
  const mixer = new THREE.AnimationMixer(root);
  const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
  mixerOutputs(actions).declared!(() => mixer.update(time), newPlace());
  return () => {
    mixer.stopAllAction();
    releaseStoppedMixerOutputs(actions);
    restoreSnapshot(snapshot);
  };
}

describe('an animated GLB joint with its own mesh', () => {
  it('skips the mesh translation and plays the joint track when a mesh holds its skeleton', async () => {
    const data = skinnedRigGlb([0, 0, 0], { carrier: 'child' });
    const source = await createGLBMesh(data, NO_SIDECAR);
    source.animations = [
      new THREE.AnimationClip('carrier', 1, [
        new THREE.VectorKeyframeTrack('Body.position', [0, 1], [0, 0, 0, 4, 0, 0]),
        new THREE.VectorKeyframeTrack('Hip.position', [0, 1], [0, 0, 0, 0, 2, 0]),
      ]),
    ];
    const root = cloneWithMaterials(source);
    const mesh = root.getObjectByName('Body') as THREE.SkinnedMesh;
    overrideGlb(root, []);
    const clip = firstBoundClip(root);
    const stop = play(root, clip);
    root.updateMatrixWorld(true);
    expect(worldVertex(mesh, 1).toArray()).toEqual([2, 1, 0]);
    expect(mesh.position.toArray()).toEqual([0, 0, 0]);
    expect(clip.tracks).toHaveLength(1);
    expect(source.animations[0]!.tracks).toHaveLength(2);
    stop();
  });

  it('keeps a skinned mesh in skeleton space when a clip collapses its parent without an override', async () => {
    const source = await createGLBMesh(skinnedRigGlb([2, 0, 0]), AS_BONES);
    const track = new THREE.VectorKeyframeTrack('Armature.scale', [0], [0, 1, 1]);
    source.animations = [new THREE.AnimationClip('collapse', 1, [track])];
    const root = cloneWithMaterials(source);
    overrideGlb(root, []);
    const stop = play(root, firstBoundClip(root));
    root.updateMatrixWorld(true);
    const mesh = root.getObjectByName('Body') as THREE.SkinnedMesh;
    expect(worldVertex(mesh, 1).toArray()).toEqual([2, 0, 0]);
    stop();
  });
  it('goes back to the file pose of a joint once a clip ends', async () => {
    const { root, x } = await rig();
    const clip = firstBoundClip(root);
    const joint = root.getObjectByProperty('uuid', clip.tracks[0]!.name.split('.')[0]!)!;
    const authored = x();
    const ending = new ClipBinding(
      { object: root, bind: () => ({ clips: [clip], targets: [joint], isStale: () => false }) },
      () => {}
    );
    ending.use([{ clip: clip.name, weight: 1, timeScale: 1 }]);
    ending.write(
      () => {
        standOn(ending.get(clip.name)!, { ...STANDING, time: 0.5 });
        ending.sample();
      },
      newPlace(),
      0.1
    );
    expect(x()).not.toBeCloseTo(authored);
    ending.use([]);
    expect(joint.matrix.elements[12]).toBe(joint.position.x);
    expect(x()).toBeCloseTo(authored);
  });
  it('reads the relay local on a scratch object for a joint and its content', async () => {
    const { root, sword } = await rig();
    overrideGlb(root, [move]);
    const local = { ...identityTransform3D(), origin: { x: 8, y: 9, z: 10 } };
    local.basis_x.y = 0.75;
    for (const node of [sword, sword.parent!]) {
      const scratch = new THREE.Object3D();
      declaredPoses.get(node)!.file(scratch, local, true);
      expect(scratch.position.toArray()).toEqual([8, 9, 10]);
      expect(scratch.updateMatrix).toBe(THREE.Object3D.prototype.updateMatrix);
    }
  });
  it('keeps the skeleton-space updater when the mesh has an animated basis', async () => {
    const source = await createGLBMesh(skinnedRigGlb([2, 0, 0], { bodyChild: true }), AS_BONES);
    const root = cloneWithMaterials(source);
    const mesh = root.getObjectByName('Body')!;
    const update = mesh.updateMatrix;
    overrideGlb(root, [move]);
    const track = new THREE.VectorKeyframeTrack('Body.scale', [0], [2, 1, 1]);
    const clip = bindClip(new THREE.AnimationClip('grow', 1, [track]), new Map([['Body', mesh]]));
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
    mixerOutputs(actions).declared!(() => mixer.update(0.5), newPlace());
    expect(mesh.updateMatrix).toBe(update);
  });
  it('plays a joint track once, independently of another instance', async () => {
    const { source, root, x } = await rig();
    overrideGlb(root, [move]);
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(firstBoundClip(root)).play();
    mixer.update(0.5);
    expect(x()).toBe(8);
    expect(root.animations[0]).toBe(source.animations[0]);
    expect(source.animations[0]!.tracks[0]!.name).toBe('Sword.position');
    mixer.stopAllAction();
    expect(x()).toBe(6);
  });
  it('composes position, scale and rotation tracks under a turned, scaled bone', async () => {
    const { root, sword } = await rig();
    overrideGlb(root, [
      pose({
        'bones/2/rotation': 'Quaternion(0,0.70710677,0,0.70710677)',
        'bones/2/scale': 'Vector3(2,2,2)',
      }),
    ]);
    const clip = new THREE.AnimationClip('turn', 1, [
      new THREE.VectorKeyframeTrack(path + '.position', [0], [1, 0, 0]),
      new THREE.VectorKeyframeTrack(path + '.scale', [0], [1, 2, 3]),
      new THREE.QuaternionKeyframeTrack(path + '.quaternion', [0], [0, 0, 0, 1]),
    ]);
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(bindClip(clip, new Map([[path, sword]]))).play();
    mixer.update(0);
    expect(sword.getWorldPosition(new THREE.Vector3()).toArray()).toEqual([
      expect.closeTo(7),
      0,
      expect.closeTo(-2),
    ]);
    expect(sword.getWorldScale(new THREE.Vector3()).toArray()).toEqual([
      expect.closeTo(2),
      expect.closeTo(4),
      expect.closeTo(6),
    ]);
    expect(sword.getWorldQuaternion(new THREE.Quaternion()).y).toBeCloseTo(Math.SQRT1_2);
  });

  it.each([['x', 'y', 'z'], ['y']] as const)(
    'plays Euler components in Godot order for %s',
    async (...axes) => {
      const { root, sword } = await rig();
      overrideGlb(root, [move]);
      sword.rotation.reorder('YXZ');
      const angles = { x: 0.4, y: 0.9, z: 0.2 };
      const tracks = axes.map(
        (axis) => new THREE.NumberKeyframeTrack(path + '.rotation[' + axis + ']', [0], [angles[axis]])
      );
      const clip = new THREE.AnimationClip('turn', 1, tracks);
      const mixer = new THREE.AnimationMixer(root);
      mixer.clipAction(bindClip(clip, new Map([[path, sword]]))).play();
      mixer.update(0);
      const expected = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(axes.length === 1 ? 0 : angles.x, angles.y, axes.length === 1 ? 0 : angles.z, 'YXZ')
      );
      expect(sword.quaternion.angleTo(expected)).toBeCloseTo(0, 5);
    }
  );

  it('plays a local joint track under its changed parent', async () => {
    const { root, x } = await rig();
    overrideGlb(root, [pose({ 'bones/2/parent': '0' })]);
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(firstBoundClip(root)).play();
    mixer.update(0.5);
    expect(x()).toBe(6);
  });
  it.each([true, false])(
    'keeps a mesh track and stop snapshot valid across a pose edit, initially posed %s',
    async (initial) => {
      const { root, x, sword } = await rig();
      overrideGlb(root, initial ? [move] : []);
      const track = new THREE.VectorKeyframeTrack(path + '.position', [0, 1], [0, 0, 0, 10, 0, 0]);
      const clip = bindClip(new THREE.AnimationClip('lift', 1, [track]), new Map([[path, sword]]));
      const snapshot = snapshotPose([sword]);
      const mixer = new THREE.AnimationMixer(root);
      const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
      const sample = mixerOutputs(actions).declared!;
      sample(() => mixer.update(0.25), newPlace());
      overrideGlb(root, initial ? [] : [move]);
      expect(x()).toBe(initial ? 9.5 : 8.5);
      sample(() => mixer.update(0.25), newPlace());
      expect(x()).toBe(initial ? 12 : 11);
      mixer.stopAllAction();
      releaseStoppedMixerOutputs(actions);
      restoreSnapshot(snapshot);
      expect(x()).toBe(initial ? 7 : 6);
    }
  );
  it('restores the current joint override when the GLB mixer stops after a live edit', async () => {
    const { root, x } = await rig();
    overrideGlb(root, []);
    const clip = firstBoundClip(root);
    const stop = play(root, clip, 0.25);
    overrideGlb(root, [move]);
    expect(x()).toBe(5.5);
    stop();
    expect(x()).toBe(6);
  });
});

describe('binding and writing imported joints', () => {
  async function bindRig() {
    const { root, x } = await rig();
    const entries = flattenGlbObjects(root);
    const prepared = prepareGlbJoints(entries);
    const bones = importedBoneTables(root)!.get('Skeleton3D')!;
    const frame = findGlbFrame(entries, 'Skeleton3D')!;
    const poses = new BonePoses(bones, false);
    const undo: Array<() => void> = [];
    const joints = bindGlbJoints(prepared, frame, bones, poses, undo);
    return { prepared, frame, bones, poses, undo, joints, x };
  }
  it('binds in bone order and writes a new pose more than once', async () => {
    const { joints, poses, x, undo } = await bindRig();
    expect(joints.map((joint) => joint.index)).toEqual([0, 1, 2]);
    poses.setPosePosition(1, { x: 5, y: 0, z: 0 });
    writeGlbBonePoses(joints, poses);
    expect(x()).toBe(10);
    poses.setPosePosition(2, { x: 6, y: 0, z: 0 });
    writeGlbBonePoses(joints, poses);
    expect(x()).toBe(12);
    for (const reset of undo.reverse()) reset();
    expect(x()).toBe(7);
  });
  it('keeps a single target across successive preparations', async () => {
    const { root, sword, x } = await rig();
    const entries = flattenGlbObjects(root);
    const bound = prepareGlbJoints(entries).bindClips(root.animations);
    expect(x()).toBe(7);
    const target = sword.parent;
    overrideGlb(root, [move]);
    overrideGlb(root, []);
    expect(sword.parent).toBe(target);
    expect(prepareGlbJoints(entries).bindClips(root.animations)).toBe(bound);
    expect(x()).toBe(7);
  });
  it('binds nothing for an unknown skeleton', async () => {
    const { prepared, frame, bones, poses, x } = await bindRig();
    const missing = bindGlbJoints(prepared, { ...frame, path: 'Missing' }, bones, poses, []);
    writeGlbBonePoses(missing, poses);
    expect(missing).toEqual([]);
    expect(x()).toBe(7);
  });
  it('writes the identity for a pose with missing bones', async () => {
    const { joints, x } = await bindRig();
    writeGlbBonePoses(joints, new BonePoses([], false));
    expect(x()).toBe(0);
  });
  it('keeps clips unchanged when nothing loaded', () => {
    const clips = [new THREE.AnimationClip('idle', 1, [])];
    expect(prepareGlbJoints([]).bySkeleton.size).toBe(0);
    expect(prepareGlbJoints([]).bindClips(clips)).toBe(clips);
  });
  it('handles an instance with no animation', async () => {
    const { root } = await rig();
    root.animations = [];
    const entries = flattenGlbObjects(root);
    prepareGlbJoints(entries);
    expect(prepareGlbJoints(entries).bindClips(root.animations)).toBe(root.animations);
  });
});

describe('a mixer holding the basis through an edit', () => {
  function swordOverride(transform: Transform3D) {
    return { ...pose({}), name: 'Sword', instanceSubPath: 'Skeleton3D/Sword', properties: { transform } };
  }
  it('restores a turned mesh in the Euler order of the bound track', async () => {
    const { root, sword } = await rig();
    const transform = {
      basis_x: { x: 0.8, y: 0, z: 0.6 },
      basis_y: { x: 0.36, y: 0.8, z: -0.48 },
      basis_z: { x: -0.48, y: 0.6, z: 0.64 },
      origin: { x: 0, y: 0, z: 0 },
    };
    overrideGlb(root, [move, swordOverride(transform)]);
    const original = sword.quaternion.clone();
    sword.rotation.reorder('YXZ');
    const tracks = ['x', 'y', 'z'].map(
      (axis) => new THREE.NumberKeyframeTrack(path + '.rotation[' + axis + ']', [0], [0])
    );
    const clip = bindClip(new THREE.AnimationClip('spin', 1, tracks), new Map([[path, sword]]));
    const stop = play(root, clip);
    expect(sword.quaternion.w).toBeCloseTo(1);
    stop();
    expect(sword.quaternion.angleTo(original)).toBeCloseTo(0, 5);
    expect(sword.rotation.order).toBe('YXZ');
  });

  it('keeps a held rotation through a shear edit and restores the shear on stop', async () => {
    const { root, sword } = await rig();
    overrideGlb(root, []);
    const track = new THREE.QuaternionKeyframeTrack(path + '.quaternion', [0], [0, 0, 0, 1]);
    const clip = bindClip(new THREE.AnimationClip('turn', 1, [track]), new Map([[path, sword]]));
    const stop = play(root, clip);
    const transform = {
      basis_x: { x: 1, y: 1, z: 0 },
      basis_y: { x: 0, y: 1, z: 0 },
      basis_z: { x: 0, y: 0, z: 1 },
      origin: { x: 0, y: 0, z: 0 },
    };
    overrideGlb(root, [move, swordOverride(transform)]);
    sword.updateMatrix();
    expect(sword.matrix.elements[4]).toBeCloseTo(0);
    stop();
    sword.updateMatrix();
    expect(sword.matrix.elements[4]).toBeCloseTo(1);
  });

  it.each<Record<string, string>>([{ show_rest_only: 'true' }, { 'bones/2/enabled': 'false' }])(
    'keeps the rest over a playing track with %j and reveals its latest sample on release',
    async (flags) => {
      const { root, x } = await rig();
      const hold = pose(flags);
      overrideGlb(root, [hold]);
      const clip = firstBoundClip(root);
      const mixer = new THREE.AnimationMixer(root);
      const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
      const sample = mixerOutputs(actions).declared!;
      sample(() => mixer.update(0.25), newPlace());
      expect(x()).toBe(7);
      overrideGlb(root, []);
      expect(x()).toBe(5.5);
      overrideGlb(root, [hold]);
      sample(() => mixer.update(0.25), newPlace());
      expect(x()).toBe(7);
      overrideGlb(root, [move]);
      expect(x()).toBe(8);
      mixer.stopAllAction();
      releaseStoppedMixerOutputs(actions);
      expect(x()).toBe(6);
    }
  );
  it('blends from the pose when a clip starts while the joint shows a different rest', async () => {
    const { root, x } = await rig();
    overrideGlb(root, [
      move,
      pose({ show_rest_only: 'true', 'bones/2/rest': 'Transform3D(1,0,0,0,1,0,0,0,1,7,0,0)' }),
    ]);
    const clip = firstBoundClip(root);
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map([[clip.name, mixer.clipAction(clip).setEffectiveWeight(0.5).play()]]);
    mixerOutputs(actions).declared!(() => mixer.update(0.5), newPlace());
    expect(x()).toBe(10);
    overrideGlb(root, [move]);
    expect(x()).toBe(7);
  });
  async function rigWithHeldHipScale() {
    const { root, x } = await rig();
    const track = new THREE.VectorKeyframeTrack('Hip.scale', [0], [2, 1, 1]);
    root.animations = [new THREE.AnimationClip('stretch', 1, [track])];
    overrideGlb(root, []);
    const stop = play(root, firstBoundClip(root));
    return { root, x, stop };
  }

  it('preserves a signed scale while a rotation track drives the bone', async () => {
    const { root, x } = await rig();
    const track = new THREE.QuaternionKeyframeTrack('Hip.quaternion', [0], [0, 0, 0, 1]);
    root.animations = [new THREE.AnimationClip('turn', 1, [track])];
    overrideGlb(root, [pose({ 'bones/1/scale': 'Vector3(1,-1,1)' })]);
    expect(x()).toBe(7);
    const stop = play(root, firstBoundClip(root));
    expect(x()).toBe(7);
    expect(root.getObjectByName('Hip')!.scale.toArray()).toEqual([1, -1, 1]);
    stop();
    expect(x()).toBe(7);
  });
  it('keeps an edited rest over a sampled scale on an ancestor bone', async () => {
    const { root, x, stop } = await rigWithHeldHipScale();
    expect(x()).toBe(11);
    overrideGlb(root, [
      pose({ 'bones/1/enabled': 'false', 'bones/1/rest': 'Transform3D(1,0,0,0,1,0,0,0,1,7,0,0)' }),
    ]);
    expect(x()).toBe(12);
    overrideGlb(root, [pose({ 'bones/1/enabled': 'false' })]);
    expect(x()).toBe(7);
    overrideGlb(root, []);
    expect(x()).toBe(11);
    stop();
    expect(x()).toBe(7);
  });

  it('shows a held scale until stop even when the scene collapses an axis', async () => {
    const { root, x, stop } = await rigWithHeldHipScale();
    expect(x()).toBe(11);
    overrideGlb(root, [pose({ 'bones/1/scale': 'Vector3(0,1,1)' })]);
    expect(x()).toBe(11);
    stop();
    expect(x()).toBe(3);
  });
});

const STANDING = { time: 0, loopMode: 0, speed: 1, isTurned: false, isMovingBack: false };

describe('two drivers of the clips of one GLB', () => {
  const SKELETON = 'Root/Model/Skeleton3D';

  /** A clip that holds Hip at an angle about y, and Crate, which is no bone, at that height. */
  const turned = (degrees: number) => {
    const half = degToRad(degrees / 2);
    const turn = [0, Math.sin(half), 0, Math.cos(half)];
    return new THREE.AnimationClip(`turn ${degrees}`, 1, [
      new THREE.QuaternionKeyframeTrack('Hip.quaternion', [0, 1], [...turn, ...turn]),
      new THREE.VectorKeyframeTrack('Crate.position', [0, 1], [0, degrees, 0, 0, degrees, 0]),
    ]);
  };

  async function playedGlb(clips = [turned(90), turned(30)], nodes = SIMULATOR) {
    const { tree, glb } = await rigScene(nodes);
    const crate = new THREE.Object3D();
    crate.name = 'Crate';
    glb.add(crate);
    glb.animations = clips;
    const rig = posedSkeletonOf(tree.at(SKELETON)!, tree, runPass(liveNodePatches, tree));
    const store = newPushStore<BoneTransport>();
    const joints = prepareGlbJoints(flattenGlbObjects(glb));
    const playback = playbackFrames(tree, treeSnapshot(tree), new Set([SKELETON]));
    const { group, bind } = joints.mixerBindings('Root/Model', store, new Map([[SKELETON, rig]]), playback)!;
    glb.add(group);
    const bindClips = () => {
      const bound = bind(glb.animations);
      return { ...bound, targets: clipTargets(subtreeObjects(glb), bound.clips), isStale: () => false };
    };
    const drive = (clip = 0, weight = 1) => {
      const place = new PosePlace();
      const bindingOf = () => new ClipBinding({ object: glb, bind: bindClips }, () => {});
      let binding = bindingOf();
      const { name } = glb.animations[clip]!;
      const draw = () => {
        binding.use([{ clip: name, weight, timeScale: 1 }]);
        const pose = () => {
          standOn(binding.get(name)!, STANDING);
          binding.sample();
        };
        binding.write(pose, place, 0.1);
      };
      const move = () => {
        place.renew();
        draw();
      };
      const bindAgain = () => {
        binding.release();
        binding = bindingOf();
      };
      /** Draws the held pose of new clips once more. */
      const rebind = () => {
        bindAgain();
        place.hold();
        draw();
      };
      /** Stops at new clips before they play. */
      const restoreUnplayed = () => {
        bindAgain();
        binding.restore();
      };
      move();
      return {
        place,
        move,
        rebind,
        restoreUnplayed,
        leaveClip: () => binding.use([]),
        stop: () => binding.release(),
      };
    };
    const pose = (skeleton = SKELETON) => {
      const listener = vi.fn();
      store.subscribe(skeleton, listener)();
      return listener.mock.calls[0]?.[0] ?? null;
    };
    const degrees = () => {
      const [turn] = pose().bones.get('Hip').rotation;
      return Math.round(radToDeg(2 * Math.atan2(turn.y, turn.w)));
    };
    return { bindClips, drive, pose, degrees, group, crate };
  }

  it('keeps the last pose when the driver before it stops', async () => {
    const { drive, pose } = await playedGlb();
    const [first, second] = [drive(), drive()];
    const last = pose();
    first.stop();
    expect(pose()).toBe(last);
    second.stop();
    expect(pose()).toBeNull();
  });

  it.each([
    [0, 30],
    [1, 90],
  ])('keeps the turn of its own clip when driver %d stops', async (stopped, own) => {
    const { drive, degrees } = await playedGlb();
    const drivers = [drive(0), drive(1)];
    for (const { move } of drivers) move();
    drivers[stopped]!.stop();
    drivers[1 - stopped]!.move();
    expect(degrees()).toBe(own);
  });

  it('keeps the place of a held driver when its clips are bound again', async () => {
    const { drive, degrees } = await playedGlb();
    const [first] = [drive(0), drive(1)];
    first!.rebind();
    expect(degrees()).toBe(30);
    first!.place.moveOn(SKELETON);
    first!.rebind();
    expect(degrees()).toBe(90);
  });

  it('starts a skeleton that it drives at its rest, also after it left its clip', async () => {
    const { drive, pose } = await playedGlb(
      undefined,
      `[node name="Driven" type="Skeleton3D" parent="."]
bones/0/name = "d0"
[node name="Seat" type="BoneAttachment3D" parent="Model/Skeleton3D"]
bone_name = "Hip"
[node name="Drive" type="BoneAttachment3D" parent="Model/Skeleton3D/Seat"]
bone_idx = 0
override_pose = true
use_external_skeleton = true
external_skeleton = NodePath("../../../../Driven")
${SIMULATOR}`
    );
    const turnOfDriven = () => pose('Root/Driven')?.drawn.globalPose(0).basis_x;
    const driver = drive();
    const start = turnOfDriven();
    driver.move();
    expect(turnOfDriven()).not.toEqual(start);
    driver.leaveClip();
    driver.move();
    expect(turnOfDriven()).toEqual(start);
  });

  it('restarts the skeleton modifiers after it left its clip', async () => {
    const { drive, pose } = await playedGlb();
    const driver = drive();
    const restarts = [pose().step.restarts];
    driver.move();
    restarts.push(pose().step.restarts);
    driver.leaveClip();
    driver.move();
    restarts.push(pose().step.restarts);
    expect(restarts).toEqual([true, false, true]);
  });

  it('goes on with its modifier history at an edit, also after a stop at clips that never played', async () => {
    const { drive, pose } = await playedGlb();
    const driver = drive();
    driver.restoreUnplayed();
    driver.move();
    driver.move();
    const { playback } = pose();
    expect(playback).toBeInstanceOf(ModifierPlayback);
    driver.rebind();
    expect(pose().playback).toBe(playback);
    expect(pose().step.restarts).toBe(false);
  });

  it('blends a clip of half the weight from the rest of the bone, and not from another driver', async () => {
    const { drive, degrees } = await playedGlb();
    drive(0);
    drive(1, 0.5);
    expect(degrees()).toBe(15);
  });

  it('keeps the clip of the other driver on a node that is no bone', async () => {
    const { drive, crate } = await playedGlb();
    const drivers = [drive(0), drive(1)];
    drivers[0]!.stop();
    expect(crate.position.y).toBe(30);
    drivers[1]!.stop();
    expect(crate.position.y).toBe(0);
  });

  it('gives no driver the samples of another to restore', async () => {
    const { bindClips, group } = await playedGlb();
    const samples = bindClips().targets.filter(({ parent }) => parent === group);
    expect(samples).not.toHaveLength(0);
    const { targets } = bindClips();
    expect(samples.filter((sample) => targets.includes(sample))).toEqual([]);
  });

  it('moves only samples and objects that have declared their pose at the bind', async () => {
    const { bindClips, group } = await playedGlb();
    const written = bindClips().clips.flatMap((clip) => [...declaredTracks.get(clip)!.tracks.keys()]);
    const [samples, others] = [true, false].map((isSample) =>
      written.filter(({ parent }) => (parent === group) === isSample)
    );
    expect(samples).not.toHaveLength(0);
    expect(others).not.toHaveLength(0);
    expect(others!.filter((object) => !declaredPoses.has(object))).toEqual([]);
  });

  it('binds clips that move no bone without an error of THREE', async () => {
    const { bindClips } = await playedGlb([
      new THREE.AnimationClip('lift', 1, [new THREE.VectorKeyframeTrack('Crate.position', [0], [0, 1, 0])]),
    ]);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => error.mockRestore());
    bindClips().release();
    expect(error).not.toHaveBeenCalled();
  });

  it('frees the samples of a driver that stops', async () => {
    const { drive, group } = await playedGlb();
    const drivers = [drive(0), drive(1)];
    expect(group.children).toHaveLength(2);
    for (const { stop } of drivers) stop();
    expect(group.children).toHaveLength(0);
  });

  it('shows the pose of the driver before it when the last driver stops', async () => {
    const { drive, pose } = await playedGlb();
    drive();
    const before = pose();
    const second = drive();
    expect(pose()).not.toBe(before);
    second.stop();
    expect(pose()).toBe(before);
  });
});

describe('clipTargets', () => {
  const nodes = ['Left', 'Right'].map((name) => Object.assign(new THREE.Object3D(), { name }));
  const [left, right] = nodes;
  const lifting = (...tracks: string[]) =>
    new THREE.AnimationClip(
      'lift',
      1,
      tracks.map((track) => new THREE.VectorKeyframeTrack(`${track}.position`, [0], [0, 1, 0]))
    );

  it('finds an object by the name that a track of the file has', () => {
    expect(clipTargets(nodes, [lifting('Left')])).toEqual([left]);
  });

  it('finds an object by the uuid that a bound track has', () => {
    expect(clipTargets(nodes, [lifting(right!.uuid)])).toEqual([right]);
  });

  it('finds each object of each clip once', () => {
    expect(clipTargets(nodes, [lifting('Left', 'Right'), lifting('Left', left!.uuid)])).toEqual([
      left,
      right,
    ]);
  });

  it.each(['Armature/Hips', 'Hips.L', '[Hips]', 'Hips: left'])(
    'finds the node of a file that names it "%s"',
    async (name) => {
      const channel = { sampler: 0, target: { node: 0, path: 'translation' } };
      const animations = [{ channels: [channel], samplers: [{ input: 1, output: 0 }] }];
      const accessors = [
        { bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] },
        { bufferView: 0, componentType: 5126, count: 3, type: 'SCALAR', min: [0], max: [1] },
      ];
      const root = await createGLBMesh(nodesGlb([{ name }], { animations, accessors }), AS_BONES);
      const moved = clipTargets(subtreeObjects(root), root.animations);
      expect(moved).toHaveLength(1);
      const from = moved[0]!.position.clone();
      const mixer = new THREE.AnimationMixer(root);
      mixer.clipAction(root.animations[0]!).play();
      mixer.update(0.5);
      expect(moved[0]!.position).not.toEqual(from);
    }
  );

  it('finds nothing without a clip or for a missing node', () => {
    expect([clipTargets(nodes, []), clipTargets(nodes, [lifting('Gone')])]).toEqual([[], []]);
  });
});
