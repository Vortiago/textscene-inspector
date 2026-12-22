import type * as THREE from 'three';
import { AnimationLoopMode } from '../../godot/scene/animation.js';

const LOOP_MODE_KEY = 'godotLoopMode';

/** @canonical Set the Godot loop mode a clip carries, when it is built or imported */
export function setClipLoopMode(clip: THREE.AnimationClip, loopMode: number): void {
  clip.userData[LOOP_MODE_KEY] = loopMode;
}

/**
 * @canonical The Godot loop mode a clip carries to each driver that plays it, LOOP_NONE where none is set
 * @perFrame
 */
export function clipLoopMode(clip: THREE.AnimationClip): number {
  const loopMode: unknown = clip.userData[LOOP_MODE_KEY];
  return typeof loopMode === 'number' ? loopMode : AnimationLoopMode.NONE;
}
