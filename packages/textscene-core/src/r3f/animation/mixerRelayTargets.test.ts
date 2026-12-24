import { AnimationClip, AnimationMixer, Object3D, VectorKeyframeTrack } from 'three';
import { expect, it } from 'vitest';
import { identityTransform3D } from '../../godot/math/transform3d';
import { mixerRelayTargets } from './mixerRelayTargets';

it('returns the current selected mixer local when a live target leaves the relay plan', () => {
  const holder = new Object3D();
  const mixer = new AnimationMixer(holder);
  const track = new VectorKeyframeTrack(holder.uuid + '.position', [0, 1], [0, 0, 0, 10, 0, 0]);
  const clip = new AnimationClip('slide', 1, [track]);
  mixer.clipAction(clip).play();
  const targets = mixerRelayTargets();
  const objects = new Map([['Root/Holder', holder]]);
  const paths = new Set(objects.keys());
  targets.move(clip, paths, objects, () => mixer.update(0.3));
  const release = targets.present('Root/Holder')!;
  holder.position.x = 8;
  targets.move(clip, null, objects, () => mixer.update(0.2));
  expect(holder.position.x).toBe(8);
  expect(release(identityTransform3D())?.origin.x).toBe(5);
  expect(targets.read('Root/Holder', identityTransform3D())).toBeUndefined();
});
