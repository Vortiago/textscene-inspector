import { useEffect, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnnounceMixerPose } from '../../contexts/AnimatedValueContext.js';
import { useRebindKey } from '../useRebindKey.js';
import type { ClipRig } from './clipBinding.js';
import { ClipPlayback, type PlaybackFrame } from './clipPlayback.js';
import type { PlaybackClass } from './clipPlayhead.js';

/**
 * Call it before a hook that reads the playback in its own frame, because frames run in mount order.
 *
 * @canonical Play the clips of a driver component on its transport, and read where each clip stands
 */
export function useClipPlayback(
  playsAs: PlaybackClass,
  rig: ClipRig | null,
  frame: PlaybackFrame
): Pick<ClipPlayback, 'playheadOf' | 'writtenAt'> {
  const announce = useAnnounceMixerPose();
  const [playback] = useState(() => new ClipPlayback(playsAs));
  const isDriven = frame.transport !== null;
  const rebindKey = useRebindKey(playback);

  useEffect(() => {
    if (isDriven && rig) return playback.bind(rig, announce);
  }, [playback, isDriven, rig, announce, rebindKey]);

  // Apart from the bind, because a rebind keeps the playheads that a stop forgets.
  useEffect(() => {
    if (isDriven) return () => playback.stop();
  }, [playback, isDriven]);

  useFrame((_, delta) => playback.step(frame, delta));
  return playback;
}
