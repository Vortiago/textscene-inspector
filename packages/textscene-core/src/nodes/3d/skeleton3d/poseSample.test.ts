import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../../godot/math/transform3d';
import { animatedPose } from '../testing/animatedPose.testkit';
import { isNewWrite, type BoneTransport, type SampledSkeleton } from './poseSample';
import { BonePoses, newBone } from './skeletonPose';

const placeAt = (x: number) => ({ ...identityTransform3D(), origin: { x, y: 0, z: 0 } });
const relayAt = (x: number, correction = false): BoneTransport => ({ transform: placeAt(x), correction });
const skeletonAt = (x: number, riderX = 0): SampledSkeleton => {
  const drawn = new BonePoses([newBone('b0'), newBone('b1')], false);
  drawn.setPosePosition(0, { x, y: 0, z: 0 });
  return { drawn, locals: new Map([['Rider', placeAt(riderX)]]) };
};

describe('isNewWrite', () => {
  it.each([
    ['a relay', relayAt],
    ['a skeleton', skeletonAt],
  ])('tells %s at a new place from one that stands, also in a new object', (_what, valueAt) => {
    expect(isNewWrite(valueAt(2), valueAt(1))).toBe(true);
    expect(isNewWrite(valueAt(1), valueAt(1))).toBe(false);
  });

  it('counts the first value, and a value of another kind, as new', () => {
    expect(isNewWrite(relayAt(1), undefined)).toBe(true);
    expect(isNewWrite(relayAt(1), relayAt(1, true))).toBe(true);
    expect(isNewWrite(skeletonAt(1), relayAt(1))).toBe(true);
  });

  it('is true for a skeleton that stands under a rider that moved', () => {
    expect(isNewWrite(skeletonAt(1, 5), skeletonAt(1, 4))).toBe(true);
  });

  it('tells a rider at another path from one that stands', () => {
    const { drawn } = skeletonAt(1);
    const under = (path: string) => ({ drawn, locals: new Map([[path, placeAt(0)]]) });
    expect(isNewWrite(under('Rider'), under('Other'))).toBe(true);
    expect(isNewWrite({ drawn, locals: new Map() }, under('Rider'))).toBe(true);
  });

  it('is false for a correction, which moves only what is drawn', () => {
    expect(isNewWrite(relayAt(2, true), relayAt(1, true))).toBe(false);
    expect(isNewWrite(relayAt(2, true), undefined)).toBe(false);
  });

  it('is false for a pose of plain tracks, which its reader turns', () => {
    const pose = animatedPose('b0', { position: { x: 2, y: 0, z: 0 } });
    pose.playback.isTurning = true;
    expect(isNewWrite(pose, undefined)).toBe(false);
    expect(isNewWrite(pose, relayAt(1))).toBe(false);
  });
});
