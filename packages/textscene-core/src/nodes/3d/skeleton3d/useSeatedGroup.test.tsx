import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import {
  AnimatedBonePosesProvider,
  useAnimatedBonePoses,
} from '../../../r3f/contexts/AnimatedBonePosesContext';
import type { PushStore } from '../../../r3f/contexts/pushStore';
import { applyNodeTransform, node3dGroupSpread, placedLocalParts } from '../../../r3f/nodeTransform';
import { animatedPose } from '../testing/animatedPose.testkit';
import type { BoneSample } from './poseSample';
import { useSeatedGroup, type BoneSeat } from './useSeatedGroup';

const SKELETON = 'Root/Skeleton3D';

function at(y: number): Transform3D {
  return { ...identityTransform3D(), origin: { x: 0, y, z: 0 } };
}

/** A seat at y = 1 in the file pose, and at y = 3 under any pushed pose. */
function seatOn(posePath: string | null): BoneSeat {
  return { posePath, localUnder: (pose) => at(pose ? 3 : 1) };
}

/** A turn about two axes, so that two Euler orders give two rotations. */
const TURNED: Transform3D = {
  basis_x: { x: 0, y: 0, z: -1 },
  basis_y: { x: 1, y: 0, z: 0 },
  basis_z: { x: 0, y: -1, z: 0 },
  origin: { x: 0, y: 0, z: 0 },
};

/** A seat at y = 1 in the file pose, and turned under any pushed pose. */
function turningSeatOn(posePath: string | null): BoneSeat {
  return { posePath, localUnder: (pose) => (pose ? TURNED : at(1)) };
}

/** A seat turned in the file pose. */
const TURNED_SEAT: BoneSeat = { posePath: SKELETON, localUnder: () => TURNED };

function expectTurned(group: THREE.Group): void {
  const turned = new THREE.Object3D();
  applyNodeTransform(turned, placedLocalParts(TURNED), 'XYZ');
  expect(group.quaternion.angleTo(turned.quaternion)).toBeCloseTo(0, 6);
}

function Seated({
  seat,
  authored,
  onStore,
}: {
  seat: BoneSeat | undefined;
  authored: Transform3D;
  onStore: (store: PushStore<BoneSample>) => void;
}) {
  onStore(useAnimatedBonePoses());
  const { group, parts } = useSeatedGroup(seat, authored);
  return <group ref={group} {...node3dGroupSpread(parts)} />;
}

/** The seated group, a push on the skeleton's store, and a render on another seat or transform. */
async function renderSeated(seat: BoneSeat | undefined, authored = at(9)) {
  let bonePoses: PushStore<BoneSample> | null = null;
  const scene = (on: BoneSeat | undefined, placed = authored) => (
    <AnimatedBonePosesProvider>
      <Seated seat={on} authored={placed} onStore={(store) => (bonePoses = store)} />
    </AnimatedBonePosesProvider>
  );
  const renderer = await ReactThreeTestRenderer.create(scene(seat));
  const group = renderer.scene.children[0]!.instance as THREE.Group;
  const push = (pose: BoneSample | null, skeleton = SKELETON) =>
    ReactThreeTestRenderer.act(async () => bonePoses!.set(skeleton, pose));
  const reseat = (on: BoneSeat | undefined) => renderer.update(scene(on));
  const reauthor = (placed: Transform3D) => renderer.update(scene(seat, placed));
  return { group, push, reseat, reauthor };
}

describe('useSeatedGroup', () => {
  it('stands the group at the seat in the file pose', async () => {
    expect((await renderSeated(seatOn(SKELETON))).group.position.y).toBeCloseTo(1, 6);
  });

  it('stands the group at the authored transform where there is no seat', async () => {
    expect((await renderSeated(undefined)).group.position.y).toBeCloseTo(9, 6);
  });

  it('moves the group with a pose pushed on the skeleton, and back when it releases', async () => {
    const { group, push } = await renderSeated(seatOn(SKELETON));
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }));
    expect(group.position.y).toBeCloseTo(3, 6);
    await push(null);
    expect(group.position.y).toBeCloseTo(1, 6);
  });

  it('holds its seat under a pose pushed on another skeleton', async () => {
    const { group, push } = await renderSeated(seatOn(SKELETON));
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }), 'Root/Other');
    expect(group.position.y).toBeCloseTo(1, 6);
  });

  it('holds a seat with no pose path under a pushed pose', async () => {
    const { group, push } = await renderSeated(seatOn(null));
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }));
    expect(group.position.y).toBeCloseTo(1, 6);
  });

  it('keeps the pushed pose when the authored transform changes under a kept seat', async () => {
    const { group, push, reauthor } = await renderSeated(seatOn(SKELETON));
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }));
    await reauthor(at(7));
    expect(group.position.y).toBeCloseTo(3, 6);
  });

  // A rotation track sets the YXZ order on its node (`applyGodotEulerOrder`).
  it('turns the group by a pushed pose under the Euler order a rotation track sets', async () => {
    const { group, push } = await renderSeated(turningSeatOn(SKELETON));
    group.rotation.order = 'YXZ';
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }));
    expectTurned(group);
  });

  it('turns the group by a new seat under the Euler order a rotation track sets', async () => {
    const { group, reseat } = await renderSeated(seatOn(SKELETON));
    group.rotation.order = 'YXZ';
    await reseat(TURNED_SEAT);
    expectTurned(group);
  });

  it('stands the group back on the file pose when a new seat stops following the pushed pose', async () => {
    const { group, push, reseat } = await renderSeated(seatOn(SKELETON));
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }));
    await reseat(seatOn(null));
    expect(group.position.y).toBeCloseTo(1, 6);
  });
});
