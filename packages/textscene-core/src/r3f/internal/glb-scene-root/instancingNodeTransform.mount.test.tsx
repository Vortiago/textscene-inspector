import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { Node3D } from '../../../nodes/base/node3d/Component';
import { createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import type { LiveNode } from '../../../resources/liveNode';
import { declaredWrites } from '../../animation/declaredPose';
import { newPlace } from '../../animation/posePlace.testkit';
import { bindClip } from '../../animation/trackTargets';
import { useInstancingNodeTransform } from './instancingNodeTransform';

const instanceNode = (rawProperties: Record<string, string> = {}): LiveNode => ({
  name: 'Model',
  type: 'Node3D',
  children: [],
  rawProperties,
  properties: {},
});

const AT_Y4 = { ...identityTransform3D(), origin: { x: 0, y: 4, z: 0 } };

/** The root `Thing` of the glTF stands at x 5 with scale 2. */
const singleRoot = () =>
  createGLBMesh(
    nodesGlb([{ name: 'Thing', mesh: 0, translation: [5, 0, 0], scale: [2, 2, 2] }], {
      extensionsUsed: ['GODOT_single_root'],
    }),
    NO_SIDECAR
  );

function Instance({ node, root, children }: { node: LiveNode; root: THREE.Object3D; children: ReactNode }) {
  const { drawn, ref } = useInstancingNodeTransform(node, root);
  return (
    <Node3D node={drawn} ref={ref}>
      <primitive object={root}>{children}</primitive>
    </Node3D>
  );
}

async function mount(child: ReactNode) {
  const root = await singleRoot();
  const scene = (node: LiveNode) => (
    <Instance node={node} root={root}>
      {child}
    </Instance>
  );
  const renderer = await ReactThreeTestRenderer.create(scene(instanceNode()));
  onTestFinished(() => renderer.unmount());
  return {
    group: root.parent as THREE.Group,
    edit: (node: LiveNode) => renderer.update(scene(node)),
  };
}

describe('an instance of a loaded GLB, at its first mount', () => {
  it('gives a child the transform of the GLB root once', async () => {
    const seen: number[][] = [];
    function Emitter() {
      const ref = useRef<THREE.Group>(null);
      useLayoutEffect(() => {
        const node = ref.current!;
        node.updateWorldMatrix(true, false);
        seen.push(node.getWorldPosition(new THREE.Vector3()).toArray());
        seen.push(node.getWorldScale(new THREE.Vector3()).toArray());
      }, []);
      return <group ref={ref} />;
    }
    await mount(<Emitter />);
    expect(seen).toEqual([
      [5, 0, 0],
      [2, 2, 2],
    ]);
  });

  it('is held by a clip that binds it then, through a write that leaves its transform', async () => {
    function HeldAtX9() {
      const ref = useRef<THREE.Group>(null);
      useEffect(() => {
        const instance = ref.current!.parent!.parent!;
        const track = new THREE.VectorKeyframeTrack('Model.position', [0, 1], [9, 0, 0, 9, 0, 0]);
        const clip = bindClip(new THREE.AnimationClip('hold', 1, [track]), new Map([['Model', instance]]));
        const mixer = new THREE.AnimationMixer(instance);
        declaredWrites(new Map([['hold', mixer.clipAction(clip).play()]]))?.(
          () => mixer.update(0.1),
          newPlace()
        );
      }, []);
      return <group ref={ref} />;
    }
    const { group, edit } = await mount(<HeldAtX9 />);
    expect(group.position.x).toBe(9);
    await edit(instanceNode({ visible: 'true' }));
    expect(group.position.x).toBe(9);
  });

  it('takes the transform that an edit writes, and gives the import transform back', async () => {
    const { group, edit } = await mount(null);
    await edit({ ...instanceNode(), properties: { transform: AT_Y4 } });
    expect(group.position.toArray()).toEqual([0, 4, 0]);
    await edit(instanceNode());
    expect(group.position.toArray()).toEqual([5, 0, 0]);
  });
});
