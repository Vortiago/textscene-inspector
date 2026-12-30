import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { AS_BONES, NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { flattenGlbObjects } from './glbHierarchy';
import { withoutGlbRootMotion } from './glbRootMotion';

const slide = (name: string) => new THREE.VectorKeyframeTrack(`${name}.position`, [0, 1], [0, 0, 0, 1, 0, 0]);
const turn = (name: string) => new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, [0], [0, 0, 0, 1]);
const grow = (name: string) => new THREE.VectorKeyframeTrack(`${name}.scale`, [0], [2, 2, 2]);
const morph = (name: string) => new THREE.NumberKeyframeTrack(`${name}.morphTargetInfluences`, [0], [1]);

/** `Thing` over `Arm`, over the meshes `Hand` and `Foot`. */
const nodesRoot = () =>
  createGLBMesh(
    nodesGlb(
      [
        { name: 'Thing', children: [1] },
        { name: 'Arm', children: [2, 3] },
        { name: 'Hand', mesh: 0 },
        { name: 'Foot', mesh: 0 },
      ],
      { extensionsUsed: ['GODOT_single_root'] }
    ),
    NO_SIDECAR
  );

/** `Body` on the bones `Hip` and `Leg`. */
const bonesRoot = () =>
  createGLBMesh(
    nodesGlb([{ name: 'Hip', children: [1] }, { name: 'Leg' }, { name: 'Body', mesh: 0, skin: 0 }], {
      skins: [{ joints: [0, 1] }],
    }),
    AS_BONES
  );

/** The names of `tracks` that a mixer still plays under `rootMotionTrack`. */
async function playedNames(
  loading: Promise<THREE.Object3D>,
  rootMotionTrack: string,
  tracks: THREE.KeyframeTrack[]
) {
  const root = await loading;
  const clips = [new THREE.AnimationClip('move', 1, tracks)];
  const [clip] = withoutGlbRootMotion(clips, root, flattenGlbObjects(root), rootMotionTrack);
  return clip!.tracks.map(({ name }) => name);
}

describe('withoutGlbRootMotion', () => {
  it('drops the position, rotation and scale of the node, and keeps those of its child', async () => {
    const tracks = [slide('Arm'), turn('Arm'), grow('Arm'), slide('Hand')];
    expect(await playedNames(nodesRoot(), 'Arm', tracks)).toEqual(['Hand.position']);
  });

  it('drops the tracks of a node at its whole path', async () => {
    const tracks = [slide('Hand'), slide('Foot')];
    expect(await playedNames(nodesRoot(), 'Arm/Hand', tracks)).toEqual(['Foot.position']);
  });

  it('drops the tracks of a bone at the path of its Skeleton3D', async () => {
    const tracks = [slide('Hip'), slide('Leg')];
    expect(await playedNames(bonesRoot(), 'Skeleton3D:Hip', tracks)).toEqual(['Leg.position']);
  });

  it('keeps the blend shapes of the node', async () => {
    const tracks = [slide('Hand'), morph('Hand')];
    expect(await playedNames(nodesRoot(), 'Arm/Hand', tracks)).toEqual(['Hand.morphTargetInfluences']);
  });

  it('drops the tracks of the scene root', async () => {
    expect(await playedNames(nodesRoot(), '.', [slide('Thing'), slide('Arm')])).toEqual(['Arm.position']);
  });

  it.each(['Hand', 'Skeleton3D:Hip', './Arm', ''])('keeps each track where none is at "%s"', async (path) => {
    expect(await playedNames(nodesRoot(), path, [slide('Arm'), slide('Hand')])).toEqual([
      'Arm.position',
      'Hand.position',
    ]);
  });
});
