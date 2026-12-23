import { expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import { relayLocalKey } from '../../../nodes/3d/skeleton3d/poseSample';
import type { RelayLocal } from '../../../nodes/shared/remotetransform/remoteTransforms';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { AnimatedBonePosesProvider, useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { useCarriedGlbNodes } from './glbCarriedNodes';
import { flattenGlbObjects, type GlbObjectEntry } from './glbHierarchy';
import type { GlbNodeMoves } from './glbNodeMoves';
import { writeGlbTransforms } from './glbTransformWriter';

const shifted = (x: number): Transform3D => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

/** `Body` at x 1.5, under the GLB root `Root/Model`. */
async function mountBody(isCarried = true) {
  const glb = await createGLBMesh(
    nodesGlb([{ name: 'Body', mesh: 0, translation: [1.5, 0, 0] }]),
    NO_SIDECAR
  );
  const root = cloneWithMaterials(glb);
  const entries = flattenGlbObjects(root);
  const moves: GlbNodeMoves = new Map([['Body', { local: undefined, isCarried }]]);
  writeGlbTransforms(entries, [], moves);
  let store: ReturnType<typeof useBoneTransport>;
  function Carried({ entries }: { entries: readonly GlbObjectEntry[] }) {
    store = useBoneTransport();
    useCarriedGlbNodes(entries, 'Root/Model', moves);
    return null;
  }
  const renderer = await ReactThreeTestRenderer.create(
    <AnimatedBonePosesProvider>
      <Carried entries={entries} />
    </AnimatedBonePosesProvider>
  );
  onTestFinished(() => renderer.unmount());
  const body = root.getObjectByName('Body')!;
  return {
    renderer,
    push: (sample: RelayLocal | null) => store.set(relayLocalKey('Root/Model/Body'), sample),
    x: () => new THREE.Vector3().setFromMatrixPosition((body.updateMatrix(), body.matrix)).x,
  };
}

it('holds a node at the pushed local until the release', async () => {
  const { push, x } = await mountBody();
  push({ transform: shifted(7), correction: false });
  expect(x()).toBe(7);
  push(null);
  expect(x()).toBe(1.5);
});

it('lays a correction over the pose the node rests at, and never over the last one', async () => {
  const { push, x } = await mountBody();
  push({ transform: shifted(2), correction: true });
  expect(x()).toBe(3.5);
  push({ transform: shifted(3), correction: true });
  expect(x()).toBe(4.5);
});

it('gives the node to the mixer where a clip of the target outlasts the relay', async () => {
  const { push, x } = await mountBody();
  push({ transform: shifted(7), correction: false, release: ({ origin }) => shifted(origin.x + 10) });
  push(null);
  expect(x()).toBe(11.5);
});

it('gives the node back when the GLB unmounts under a held sample', async () => {
  const { renderer, push, x } = await mountBody();
  push({ transform: shifted(7), correction: false });
  await renderer.unmount();
  expect(x()).toBe(1.5);
});

it('ignores a sample for a node no relay on a bone names', async () => {
  const { push, x } = await mountBody(false);
  push({ transform: shifted(7), correction: false });
  expect(x()).toBe(1.5);
});
