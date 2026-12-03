import type { AnimationAction, AnimationClip } from 'three';
import { perObject } from '@textscene/utils/perObject';
import { declaredWrites } from './declaredPose';
import { splitTrackName } from './trackTargets';

const uuidsDrivenBy = perObject((clip: AnimationClip): readonly string[] => [
  ...new Set(clip.tracks.map((track) => splitTrackName(track.name).path)),
]);

/** Cache the driven objects and their declared writes for the lifetime of this mixer. */
export const mixerOutputs = perObject((actions: ReadonlyMap<string, AnimationAction>) => ({
  uuids: new Set([...actions.values()].flatMap((action) => uuidsDrivenBy(action.getClip()))),
  declared: declaredWrites(actions),
}));
