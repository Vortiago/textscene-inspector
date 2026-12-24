import { AnimationClip, AnimationMixer, NumberKeyframeTrack, Object3D, VectorKeyframeTrack } from 'three';
import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../godot/math/transform3d';
import type { HoldsBack } from './clipPlayback/movedTargets';
import { applyDeclaredPose, declaredPoses, declaredWrites, publishDeclaredPose } from './declaredPose';
import { mixerRelayTargets } from './mixerRelayTargets';
import { newPlace } from './posePlace.testkit';
import { bindClip } from './trackTargets';

describe('mixerRelayTargets', () => {
  const PATH = 'Root/Holder';

  /** A mixer that slides a holder 10 a second, under the relay plan that `move` gets. */
  function stage() {
    const holder = new Object3D();
    const mixer = new AnimationMixer(holder);
    const track = new VectorKeyframeTrack(holder.uuid + '.position', [0, 1], [0, 0, 0, 10, 0, 0]);
    const clip = new AnimationClip('slide', 1, [track]);
    mixer.clipAction(clip).play();
    const at = { isRelayed: false };
    const relay = { transform: identityTransform3D(), correction: false };
    const targets = mixerRelayTargets({ valueAt: () => (at.isRelayed ? relay : undefined) });
    const objects = new Map([[PATH, holder]]);
    const relayed = new Set(objects.keys());
    const move = (seconds: number, paths: ReadonlySet<string> | null = relayed) =>
      targets.move(clip, paths, objects, () => mixer.update(seconds));
    move(0.3);
    return { at, holder, targets, clip, objects, relayed, move, release: targets.releaseOf(PATH)! };
  }

  it('returns the current selected mixer local when a live target leaves the relay plan', () => {
    const { at, holder, targets, move, release } = stage();
    at.isRelayed = true;
    holder.position.x = 8;
    move(0.2, null);
    expect(holder.position.x).toBe(8);
    expect(release(identityTransform3D())?.origin.x).toBe(5);
    at.isRelayed = false;
    move(0.1, null);
    expect(holder.position.x).toBe(6);
    expect(targets.read(PATH, identityTransform3D())).toBeUndefined();
  });

  it('writes the sampled local again after the relay ends', () => {
    const { at, holder, move } = stage();
    at.isRelayed = true;
    move(0.1);
    at.isRelayed = false;
    holder.position.x = 8;
    move(0.1);
    expect(holder.position.x).toBe(5);
  });

  it('holds the sample of a target back while the driver relays it, also once the targets are cleared', () => {
    const { at, holder, targets, clip, objects, relayed } = stage();
    let isHeldBack: HoldsBack = () => false;
    targets.move(clip, relayed, objects, (holdsBack) => void (isHeldBack = holdsBack!));
    const seen = () => [holder, new Object3D()].map(isHeldBack);
    expect(seen()).toEqual([false, false]);
    at.isRelayed = true;
    targets.clear();
    expect(seen()).toEqual([true, false]);
    at.isRelayed = false;
    expect(seen()).toEqual([false, false]);
  });

  it('keeps the release of a target over a new relay plan of the same clip', () => {
    const { targets, move, release } = stage();
    move(0.2, new Set([PATH]));
    expect(targets.releaseOf(PATH)).toBe(release);
    expect(release(identityTransform3D())?.origin.x).toBe(5);
  });

  it('leaves the sample of another mixer alone on a pose that was declared after its clip was bound', () => {
    const { holder, objects, move } = stage();
    publishDeclaredPose(holder, (object) => void object.position.setX(1));
    const at8 = new AnimationClip('stand', 1, [new NumberKeyframeTrack(`${PATH}.position[x]`, [0], [8])]);
    const other = new AnimationMixer(holder);
    const action = other.clipAction(bindClip(at8, objects)).play();
    const write = declaredWrites(new Map([['stand', action]]))!;
    move(0.1);
    write(() => other.update(0), newPlace());
    applyDeclaredPose(holder, declaredPoses.get(holder)!);
    expect(holder.position.x).toBe(8);
  });
});
