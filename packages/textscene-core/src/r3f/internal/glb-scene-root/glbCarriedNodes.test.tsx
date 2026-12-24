import { describe, expect, it, onTestFinished, vi } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import { relayLocalKey } from '../../../nodes/3d/skeleton3d/poseSample';
import type { RelayLocal } from '../../../nodes/shared/remotetransform/remoteTransforms';
import { cloneWithMaterials, createGLBMesh } from '../../../resources/formats/glb/glbProcessing';
import { applyRootScale } from '../../../resources/formats/glb/rootScale';
import { NO_SIDECAR } from '../../../resources/formats/glb/testing/noSidecar';
import { nodesGlb } from '../../../resources/formats/glb/testing/nodesGlb';
import { skinnedRigGlb } from '../../../resources/formats/glb/testing/skinnedRigGlb';
import { nodeNameOf } from '../../../utils/nodePath';
import { declaredWrites } from '../../animation/declaredPose';
import { newPlace } from '../../animation/posePlace.testkit';
import { bindClip } from '../../animation/trackTargets';
import { AnimatedBonePosesProvider, useBoneTransport } from '../../contexts/AnimatedBonePosesContext';
import { updateAsDrawnFrame } from '../../testing/drawnFrame';
import { enterFrame } from '../../writeOrder';
import { prepareGlbJoints } from './glbBonePoses';
import { useCarriedGlbNodes } from './glbCarriedNodes';
import { expectBoundsWhereDrawn, worldPosition, worldVertex } from './glbGraph.testkit';
import { flattenGlbObjects, type GlbObjectEntry } from './glbHierarchy';
import type { GlbNodeMoves } from './glbNodeMoves';
import { writeGlbTransforms } from './glbTransformWriter';

const shifted = (x: number): Transform3D => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });

interface CarriedProps {
  entries: readonly GlbObjectEntry[];
  moves: GlbNodeMoves;
  seating: object;
}

const CARRIED = { local: undefined, isCarried: true };

/** `Body` at x 1.5 holds `Child` at x 1. */
const PLAIN = nodesGlb([
  { name: 'Body', mesh: 0, translation: [1.5, 0, 0], children: [1] },
  { name: 'Child', mesh: 0, translation: [1, 0, 0] },
]);

/** The joint `Hip` holds `Sword`, so `Armature/Skeleton3D/Hip` is a BoneAttachment3D. */
const HELD_SWORD = nodesGlb(
  [
    { name: 'Armature', children: [1, 2] },
    { name: 'Hip', children: [3] },
    { name: 'Body', mesh: 0, skin: 0 },
    { name: 'Sword', mesh: 0 },
  ],
  { skins: [{ joints: [1] }] }
);

/** Mounts `file` under the GLB root `Root/Model`. A relay carries the node at `path`. */
async function mountNodes({
  file = PLAIN,
  path = 'Body',
  isCarried = true,
  bake,
}: { file?: ArrayBuffer; path?: string; isCarried?: boolean; bake?: number } = {}) {
  const glb = await createGLBMesh(file, NO_SIDECAR);
  if (bake) applyRootScale(glb, { scale: bake, bake: true });
  const root = cloneWithMaterials(glb);
  const entries = flattenGlbObjects(root);
  const moves: GlbNodeMoves = new Map([[path, { local: undefined, isCarried }]]);
  writeGlbTransforms(entries, [], moves);
  let store: ReturnType<typeof useBoneTransport>;
  function Carried({ entries, moves, seating }: CarriedProps) {
    store = useBoneTransport();
    useCarriedGlbNodes(entries, 'Root/Model', moves, seating);
    return null;
  }
  const carried = (moves: GlbNodeMoves) => (
    <AnimatedBonePosesProvider>
      <Carried entries={entries} moves={moves} seating={{}} />
    </AnimatedBonePosesProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(carried(moves));
  onTestFinished(() => renderer.unmount());
  return {
    root,
    entries,
    renderer,
    /** What an edit of the scene does: a new map, of the same moves unless the edit changes a relay. */
    seatAnew: (edited: GlbNodeMoves = moves) => renderer.update(carried(new Map(edited))),
    push: (sample: RelayLocal | null) => store.set(relayLocalKey(`Root/Model/${path}`), sample),
    /** Where the node at `path` draws in the space of the GLB root. */
    x() {
      updateAsDrawnFrame(root);
      return worldPosition(root, nodeNameOf(path))[0];
    },
  };
}

/** Gives the function that lets a clip write x 5 to `Body` once more. */
function clipOnBody(root: THREE.Object3D) {
  const body = root.getObjectByName('Body')!;
  const track = new THREE.VectorKeyframeTrack('Body.position', [0, 1], [5, 0, 0, 5, 0, 0]);
  const clip = bindClip(new THREE.AnimationClip('hold', 1, [track]), new Map([['Body', body]]));
  const mixer = new THREE.AnimationMixer(root);
  const move = declaredWrites(new Map([['hold', mixer.clipAction(clip).play()]]))!;
  return () => move(() => mixer.update(0.1), newPlace());
}

describe('useCarriedGlbNodes', () => {
  it('holds a node at the pushed local until the release', async () => {
    const { push, x } = await mountNodes();
    push({ transform: shifted(7), correction: false });
    expect(x()).toBe(7);
    push(null);
    expect(x()).toBe(1.5);
  });

  it('lays each correction over the resting pose, not over the last correction', async () => {
    const { push, x } = await mountNodes();
    push({ transform: shifted(2), correction: true });
    expect(x()).toBe(3.5);
    push({ transform: shifted(3), correction: true });
    expect(x()).toBe(4.5);
  });

  it('lays a correction over the pose a clip holds, not over the resting pose', async () => {
    const { root, push, x } = await mountNodes();
    const sampleClip = clipOnBody(root);
    const drawn: number[] = [];
    for (const correction of [2, 3]) {
      sampleClip();
      push({ transform: shifted(correction), correction: true });
      drawn.push(x()!);
    }
    push(null);
    expect([...drawn, x()]).toEqual([7, 8, 5]);
  });

  // remote_transform_3d.cpp:118-126
  it('shows a relay over the clip in its own frame, and the clip from the next frame on', async () => {
    const { root, push, seatAnew, x } = await mountNodes();
    const sampleClip = clipOnBody(root);
    push({ transform: shifted(7), correction: false });
    sampleClip();
    expect(x()).toBe(7);
    enterFrame(enterFrame(0));
    sampleClip();
    expect(x()).toBe(5);
    await seatAnew();
    expect(x()).toBe(5);
  });

  it.each([
    ['Body', 5],
    ['Body/Child', 7],
  ])(
    'lays the correction of %s under a baked root scale in the units of the scene',
    async (path, expected) => {
      const { push, x } = await mountNodes({ path, bake: 2 });
      push({ transform: shifted(2), correction: true });
      expect(x()).toBe(expected);
    }
  );

  it('lets a correction go before a relay places the node (edge case)', async () => {
    const { push, x } = await mountNodes();
    push({ transform: shifted(2), correction: true });
    push({ transform: shifted(7), correction: false });
    expect(x()).toBe(7);
    push({ transform: shifted(2), correction: true });
    expect(x()).toBe(3.5);
  });

  it('applies the release of a relay to the resting pose', async () => {
    const { push, x } = await mountNodes();
    push({ transform: shifted(7), correction: false, release: ({ origin }) => shifted(origin.x + 10) });
    push(null);
    expect(x()).toBe(11.5);
  });

  it('keeps the relay of a held sample through a new seating of the attachments', async () => {
    const { push, seatAnew, x } = await mountNodes();
    const release = vi.fn();
    push({ transform: shifted(7), correction: false, release });
    await seatAnew();
    expect(x()).toBe(7);
    expect(release).not.toHaveBeenCalled();
  });

  it('keeps the relay of a held sample when an edit adds a relay for another node', async () => {
    const { push, seatAnew, x } = await mountNodes();
    const release = vi.fn();
    push({ transform: shifted(7), correction: false, release });
    await seatAnew(new Map(['Body/Child', 'Body'].map((path) => [path, CARRIED])));
    expect(x()).toBe(7);
    expect(release).not.toHaveBeenCalled();
  });

  it('forgets the sample of a bone attachment that its relay releases while it has no seat', async () => {
    const path = 'Armature/Skeleton3D/Hip';
    const { entries, push, seatAnew } = await mountNodes({ file: HELD_SWORD, path });
    const { seated } = prepareGlbJoints(entries);
    const seat = { local: shifted(1), write: vi.fn() };
    seated.set(path, seat);
    push({ transform: shifted(2), correction: false });
    expect(seat.write).toHaveBeenLastCalledWith(shifted(2));
    seated.delete(path);
    push(null);
    seat.write.mockClear();
    seated.set(path, seat);
    await seatAnew();
    expect(seat.write).not.toHaveBeenCalled();
  });

  it('gives the node back when an edit takes its relay away', async () => {
    const { push, seatAnew, x } = await mountNodes();
    push({ transform: shifted(7), correction: false });
    await seatAnew(new Map());
    expect(x()).toBe(1.5);
    push({ transform: shifted(8), correction: false });
    expect(x()).toBe(1.5);
  });

  it('gives the node back when the GLB unmounts under a held sample', async () => {
    const { renderer, push, x } = await mountNodes();
    push({ transform: shifted(7), correction: false });
    await renderer.unmount();
    expect(x()).toBe(1.5);
  });

  it('ignores a sample for a node no relay on a bone names', async () => {
    const { push, x } = await mountNodes({ isCarried: false });
    push({ transform: shifted(7), correction: false });
    expect(x()).toBe(1.5);
  });

  it('bounds a rig where each sample and the release put its armature', async () => {
    const { root, push } = await mountNodes({ file: skinnedRigGlb([0, 0, 0]), path: 'Armature' });
    const mesh = root.getObjectByName('Body') as THREE.SkinnedMesh;
    mesh.computeBoundingSphere();
    for (const x of [2, 8, 0]) {
      push(x ? { transform: shifted(x), correction: false } : null);
      updateAsDrawnFrame(root);
      expect(worldVertex(mesh, 0).x).toBe(x);
      expectBoundsWhereDrawn(mesh);
    }
  });
});
