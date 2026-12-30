import type * as THREE from 'three';
import { sameNodePath } from '../../../godot/string/nodePathParts.js';
import { godotJoint, godotNodePaths } from '../../../resources/formats/glb/godotNodes.js';
import { nameInClips } from '../../../resources/formats/glb/nameInClips.js';
import { bindJointTracks } from '../../animation/trackTargets.js';
import type { GlbObjectEntry } from './glbHierarchy.js';

// animation_mixer.cpp:1234, 1870-1876
/** `clips` without the transform tracks at `rootMotionTrack`, which move nothing. */
export function withoutGlbRootMotion(
  clips: THREE.AnimationClip[],
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  rootMotionTrack: string
): THREE.AnimationClip[] {
  if (rootMotionTrack === '') return clips;
  const held = sameNodePath('.', rootMotionTrack)
    ? root
    : entries.find(({ object }) => isAnimatedAt(object, rootMotionTrack))?.object;
  if (!held) return clips;
  const skipped = new Map([[nameInClips(held), 'skip' as const]]);
  return clips.map((clip) => bindJointTracks(clip, skipped));
}

// gltf_document.cpp:5475-5483
function isAnimatedAt(object: THREE.Object3D, path: string): boolean {
  const joint = godotJoint(object);
  const paths = joint ? [`${joint.skeleton}:${joint.name}`] : godotNodePaths(object);
  return paths.some((own) => sameNodePath(own, path));
}
