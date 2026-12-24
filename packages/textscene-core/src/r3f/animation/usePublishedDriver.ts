import { useEffect, useMemo } from 'react';
import type { Object3D } from 'three';
import { useRegisterDriver, type AnimationDriverEntry } from '../contexts/AnimationDriverContext.js';

/** The entry of a driver whose object can still be loading. */
type LoadingDriver = Omit<AnimationDriverEntry, 'object'> & { object: Object3D | null };

/**
 * Gives the entry back, or null while the driver has no object or no clip to play.
 *
 * @canonical Publish a driver's clips, selected or not, for the AnimationTree whose `anim_player` names it
 */
export function usePublishedDriver(
  nodePath: string | null,
  { object, clips, hasUnreadClips, bind }: LoadingDriver
): AnimationDriverEntry | null {
  const registerDriver = useRegisterDriver();
  const entry = useMemo(
    () => (object && clips.length > 0 ? { object, clips, hasUnreadClips, bind } : null),
    [object, clips, hasUnreadClips, bind]
  );
  useEffect(() => {
    if (entry && nodePath !== null) return registerDriver(nodePath, entry);
  }, [entry, nodePath, registerDriver]);
  return entry;
}
