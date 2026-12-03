/**
 * The uuids of the objects a mixer's actions drive. A bound clip names each track by its target's
 * uuid (`trackTargets.ts`), so the set is read off the track names, once for each clip.
 */

import type { AnimationAction, AnimationClip } from 'three';
import { perObject } from '@textscene/utils/perObject';
import { declaredWrites } from './declaredPose';
import { splitTrackName } from './trackTargets';

const uuidsDrivenBy = perObject((clip: AnimationClip): readonly string[] => [
  ...new Set(clip.tracks.map((track) => splitTrackName(track.name).path)),
]);

/** The uuids that `actions` move. A rebuilt mixer holds a new map, so the set builds again. */
export const mixerOutputs = perObject((actions: ReadonlyMap<string, AnimationAction>) => ({
  uuids: new Set([...actions.values()].flatMap((action) => uuidsDrivenBy(action.getClip()))),
  declared: declaredWrites(actions),
}));
