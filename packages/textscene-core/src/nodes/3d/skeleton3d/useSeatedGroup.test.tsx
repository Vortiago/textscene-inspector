import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { identityTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import {
  AnimatedBonePosesProvider,
  useAnimatedBonePoses,
} from '../../../r3f/contexts/AnimatedBonePosesContext';
import type { PushStore } from '../../../r3f/contexts/pushStore';
import { node3dGroupSpread } from '../../../r3f/nodeTransform';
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

/** The seated group, and a push on the skeleton's store. */
async function renderSeated(seat: BoneSeat | undefined, authored = at(9)) {
  let bonePoses: PushStore<BoneSample> | null = null;
  const renderer = await ReactThreeTestRenderer.create(
    <AnimatedBonePosesProvider>
      <Seated seat={seat} authored={authored} onStore={(store) => (bonePoses = store)} />
    </AnimatedBonePosesProvider>
  );
  const group = renderer.scene.children[0]!.instance as THREE.Group;
  const push = (pose: BoneSample | null) =>
    ReactThreeTestRenderer.act(async () => bonePoses!.set(SKELETON, pose));
  return { group, push };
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

  it('holds a seat with no pose path under a pushed pose', async () => {
    const { group, push } = await renderSeated(seatOn(null));
    await push(animatedPose('b0', { position: { x: 0, y: 5, z: 0 } }));
    expect(group.position.y).toBeCloseTo(1, 6);
  });
});
