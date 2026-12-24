import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { flattenGlbObjects } from './glbHierarchy';
import { bindInstanceClips } from './instancingNodeTransform';

/** The names of `tracks` once bound to a GLB of the root `Thing` over `Kid`, and what they can name. */
async function boundNames(...tracks: THREE.KeyframeTrack[]) {
  const nodes = [
    { name: 'Thing', mesh: 0, children: [1] },
    { name: 'Kid', mesh: 0 },
  ];
  const file = nodesGlb(nodes, { extensionsUsed: ['GODOT_single_root'] });
  const root = await createGLBMesh(file, NO_SIDECAR);
  const group = new THREE.Group();
  const clips = [new THREE.AnimationClip('move', 1, tracks)];
  const [clip] = bindInstanceClips(clips, root, flattenGlbObjects(root), group);
  return { names: clip!.tracks.map(({ name }) => name), root, group };
}

const morphOf = (name: string) => new THREE.NumberKeyframeTrack(`${name}.morphTargetInfluences`, [0], [1]);

describe('bindInstanceClips', () => {
  it('binds each transform track of the root to the group of the instance', async () => {
    const { names, group } = await boundNames(
      new THREE.VectorKeyframeTrack('Thing.position', [0], [1, 2, 3]),
      new THREE.QuaternionKeyframeTrack('Thing.quaternion', [0], [0, 0, 0, 1]),
      new THREE.VectorKeyframeTrack('Thing.scale', [0], [1, 2, 3])
    );
    expect(names).toEqual(['position', 'quaternion', 'scale'].map((part) => `${group.uuid}.${part}`));
  });

  it('keeps a morph track on the mesh it names, the root included', async () => {
    const { names, root } = await boundNames(morphOf('Thing'), morphOf('Kid'));
    const kid = root.getObjectByName('Kid')!;
    expect(names).toEqual([`${root.uuid}.morphTargetInfluences`, `${kid.uuid}.morphTargetInfluences`]);
  });

  it('keeps a track that an earlier binding gave to a joint', async () => {
    const name = `${new THREE.Bone().uuid}.position`;
    const { names } = await boundNames(new THREE.VectorKeyframeTrack(name, [0], [1, 2, 3]));
    expect(names).toEqual([name]);
  });
});
