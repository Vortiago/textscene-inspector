import * as THREE from 'three';
import type { RenderClear, TargetRenderState } from './renderGate';

/** Begins and finishes one render of `state`, as a pass whose draw returns does. */
export function finishedRender(
  state: TargetRenderState,
  clearMode: number,
  projectClearColor = new THREE.Color()
): RenderClear {
  const clear = state.beginRender(clearMode, projectClearColor);
  state.finishRender(clear);
  return clear;
}
