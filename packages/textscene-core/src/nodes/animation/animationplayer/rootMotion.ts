import { storedNodePath } from '../../../godot/string/nodePathParts.js';
import { nodePathLiteral } from '../../../godot/variant/variantParser.js';
import type { GodotAnimation } from './animationResolver';

/** @canonical The path that `root_motion_track` of an AnimationMixer holds, empty where it holds none */
export function rootMotionTrackOf(properties: Readonly<Record<string, string>>): string {
  return storedNodePath(nodePathLiteral(properties.root_motion_track ?? '') ?? '');
}

// animation_mixer.cpp:1234, 1870-1876
/** `animation` without the transform tracks at `rootMotionTrack`, a stored path. They move nothing. */
export function withoutRootMotion(animation: GodotAnimation, rootMotionTrack: string): GodotAnimation {
  if (rootMotionTrack === '') return animation;
  const tracks = animation.tracks.filter(
    ({ type, targetPath, subnames }) =>
      type === 'value' || storedNodePath([targetPath, ...subnames].join(':')) !== rootMotionTrack
  );
  return { ...animation, tracks };
}
