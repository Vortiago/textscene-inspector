import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGLBMesh, cloneWithMaterials } from '../../../resources/formats/glb/glbProcessing';
import { AS_BONES } from '../../../resources/formats/glb/testing/noSidecar';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { bindClip } from '../../animation/trackTargets';
import { snapshotPose, restoreSnapshot, subtreeObjects } from '../../animation/poseSnapshot';
import { BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { importedBoneTables } from '../../../resources/formats/glb/godotNodes';
import { mixerOutputs, releaseStoppedMixerOutputs } from '../../animation/mixerOutputs';
import { bindGlbClips, prepareGlbJoints, bindGlbJoints, writeGlbBonePoses } from './glbBonePoses';
import { flattenGlbObjects } from './glbHierarchy';
import { findGlbFrame } from './glbPathLookup';
import { applyGlbNodeOverrides } from './glbNodeOverrides';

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

describe('an animated GLB joint with its own mesh', () => {
  it('keeps the skeleton-space updater when the mesh has an animated basis', async () => {
    const source = await createGLBMesh(skinnedRigGlb([2, 0, 0], { bodyChild: true }), AS_BONES);
    const root = cloneWithMaterials(source);
    const mesh = root.getObjectByName('Body')!;
    const update = mesh.updateMatrix;
    applyGlbNodeOverrides(root, [move]);
    const track = new THREE.VectorKeyframeTrack('Body.scale', [0], [2, 1, 1]);
    const clip = bindClip(new THREE.AnimationClip('grow', 1, [track]), new Map([['Body', mesh]]));
    const mixer = new THREE.AnimationMixer(root);
    const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
    mixerOutputs(actions).declared!(() => mixer.update(0.5));
    expect(mesh.updateMatrix).toBe(update);
  });
  it('plays a joint track once, independently of another instance', async () => {
    const { source, root, x } = await rig();
    applyGlbNodeOverrides(root, [move]);
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(bindGlbClips(flattenGlbObjects(root), root.animations)[0]!).play();
    mixer.update(0.5);
    expect(x()).toBe(8);
    expect(root.animations[0]).toBe(source.animations[0]);
    expect(source.animations[0]!.tracks[0]!.name).toBe('Sword.position');
    mixer.stopAllAction();
    expect(x()).toBe(6);
  });
  it('composes position, scale and rotation tracks under a turned, scaled bone', async () => {
    const { root, sword } = await rig();
    applyGlbNodeOverrides(root, [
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
      applyGlbNodeOverrides(root, [move]);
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
    applyGlbNodeOverrides(root, [pose({ 'bones/2/parent': '0' })]);
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(bindGlbClips(flattenGlbObjects(root), root.animations)[0]!).play();
    mixer.update(0.5);
    expect(x()).toBe(6);
  });
  it.each([true, false])(
    'keeps a mesh track and stop snapshot valid across a pose edit, initially posed %s',
    async (initial) => {
      const { root, x, sword } = await rig();
      applyGlbNodeOverrides(root, initial ? [move] : []);
      const track = new THREE.VectorKeyframeTrack(path + '.position', [0, 1], [0, 0, 0, 10, 0, 0]);
      const clip = bindClip(new THREE.AnimationClip('lift', 1, [track]), new Map([[path, sword]]));
      const snapshot = snapshotPose([sword]);
      const mixer = new THREE.AnimationMixer(root);
      const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
      const sample = mixerOutputs(actions).declared!;
      sample(() => mixer.update(0.25));
      applyGlbNodeOverrides(root, initial ? [] : [move]);
      expect(x()).toBe(initial ? 9.5 : 8.5);
      sample(() => mixer.update(0.25));
      expect(x()).toBe(initial ? 12 : 11);
      mixer.stopAllAction();
      releaseStoppedMixerOutputs(actions);
      restoreSnapshot(snapshot);
      expect(x()).toBe(initial ? 7 : 6);
    }
  );
  it('restores the current joint override when the GLB mixer stops after a live edit', async () => {
    const { root, x } = await rig();
    applyGlbNodeOverrides(root, []);
    const snapshot = snapshotPose(subtreeObjects(root));
    const mixer = new THREE.AnimationMixer(root);
    const clip = bindGlbClips(flattenGlbObjects(root), root.animations)[0]!;
    const actions = new Map([[clip.name, mixer.clipAction(clip).play()]]);
    mixerOutputs(actions).declared!(() => mixer.update(0.25));
    applyGlbNodeOverrides(root, [move]);
    expect(x()).toBe(5.5);
    mixer.stopAllAction();
    releaseStoppedMixerOutputs(actions);
    restoreSnapshot(snapshot);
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
    const bound = bindGlbClips(entries, root.animations);
    expect(x()).toBe(7);
    const target = sword.parent;
    applyGlbNodeOverrides(root, [move]);
    applyGlbNodeOverrides(root, []);
    expect(sword.parent).toBe(target);
    expect(bindGlbClips(entries, root.animations)).toBe(bound);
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
    expect(bindGlbClips([], clips)).toBe(clips);
  });
  it('handles an instance with no animation', async () => {
    const { root } = await rig();
    root.animations = [];
    const entries = flattenGlbObjects(root);
    prepareGlbJoints(entries);
    expect(bindGlbClips(entries, root.animations)).toBe(root.animations);
  });
});
