import type * as THREE from 'three';
import type { ClipSlice } from '../../../../godot/import/animationImport.js';
import { bakedClip, ClipBakePlan } from '../clipSlices';

export function sliceClip(clip: THREE.AnimationClip, slices: readonly ClipSlice[], fps: number) {
  const plan = new ClipBakePlan(fps);
  const result = plan.add(clip, slices);
  plan.bake();
  return result.map(bakedClip);
}
