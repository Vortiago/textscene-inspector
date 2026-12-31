import * as THREE from 'three';
import { withFrameStep } from '../frameProfile/frameProfile';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState';
import {
  createDepthPrepass,
  type DepthPrepass,
  type DepthPrepassOptions,
} from '../../shaders/pipeline/depthPrepass';

/** The project renderer's prepass of a scene, timed as the frame profile's "Depth prepass" step. */
export function createSceneDepthPrepass(
  options: Pick<DepthPrepassOptions, 'renderingMethod' | 'isEnabled' | 'disabledVendors'> = {}
): DepthPrepass {
  return createDepthPrepass({ ...options, drawsNormalRoughness, timed });
}

/** @perFrame */
function drawsNormalRoughness(): boolean {
  return screenSpaceState[SCREEN_SPACE_STATE.writesNormals] === 1;
}

/** @perFrame */
function timed(renderer: THREE.WebGLRenderer, draw: () => void): void {
  withFrameStep(renderer, 'Depth prepass', draw);
}
