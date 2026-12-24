import { AnimationClip, AnimationMixer, Object3D, VectorKeyframeTrack } from 'three';
import { describe, expect, it } from 'vitest';
import { identityTransform3D } from '../../godot/math/transform3d';
import { drawnRelays, mixerRelayTargets } from './mixerRelayTargets';

describe('mixerRelayTargets', () => {
  const PATH = 'Root/Holder';

  /** A mixer that slides a holder 10 a second, and the relay plan that `move` gives it. */
  function stage() {
    const holder = new Object3D();
    const mixer = new AnimationMixer(holder);
    const track = new VectorKeyframeTrack(holder.uuid + '.position', [0, 1], [0, 0, 0, 10, 0, 0]);
    const clip = new AnimationClip('slide', 1, [track]);
    mixer.clipAction(clip).play();
    const targets = mixerRelayTargets();
    const objects = new Map([[PATH, holder]]);
    const relayed = new Set(objects.keys());
    const move = (seconds: number, paths: ReadonlySet<string> | null = relayed) =>
      targets.move(clip, paths, objects, () => mixer.update(seconds));
    move(0.3);
    return { holder, targets, move, release: targets.releaseOf(PATH)! };
  }

  it('returns the current selected mixer local when a live target leaves the relay plan', () => {
    const { holder, targets, move, release } = stage();
    drawnRelays.add(holder);
    holder.position.x = 8;
    move(0.2, null);
    expect(holder.position.x).toBe(8);
    expect(release(identityTransform3D())?.origin.x).toBe(5);
    expect(targets.read(PATH, identityTransform3D())).toBeUndefined();
  });

  it('writes the sampled local on a target that shows no relay', () => {
    const { holder, move } = stage();
    drawnRelays.add(holder);
    move(0.1);
    drawnRelays.delete(holder);
    holder.position.x = 8;
    move(0.1);
    expect(holder.position.x).toBe(5);
  });

  it('keeps the release of a target while its clip plays', () => {
    const { targets, move, release } = stage();
    move(0.2);
    expect(targets.releaseOf(PATH)).toBe(release);
  });
});
