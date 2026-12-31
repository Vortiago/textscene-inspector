import * as THREE from 'three';
import { withFrameStep } from '../frameProfile/frameProfile';
import { SCREEN_SPACE_STATE, screenSpaceState } from '../screenSpaceEffects/screenSpaceState';
import {
  createDepthPrepass,
  type DepthPrepass,
  type DepthPrepassOptions,
} from '../../shaders/pipeline/depthPrepass';
import { buffersRead, readScratch } from '../../shaders/spatial/buffersRead';

/** The project renderer's prepass of a scene, timed as the frame profile's "Depth prepass" step. */
export function createSceneDepthPrepass(
  options: Pick<DepthPrepassOptions, 'renderingMethod' | 'isEnabled' | 'disabledVendors'> = {}
): DepthPrepass {
  return createDepthPrepass({ ...options, drawsNormalRoughness, timed });
}

/** Written only by `drawsNormalRoughness`, in each prepass of a mode that replaces the surfaces. */
const read = readScratch();

/**
 * `render_forward_clustered.cpp:1893-1907`
 * @perFrame
 */
function drawsNormalRoughness(scene: THREE.Scene, camera: THREE.Camera): boolean {
  if (screenSpaceState[SCREEN_SPACE_STATE.writesNormals] === 1) return true;
  return buffersRead(scene, camera, read).hints.has('hint_normal_roughness_texture');
}

/** @perFrame */
function timed(renderer: THREE.WebGLRenderer, draw: () => void): void {
  withFrameStep(renderer, 'Depth prepass', draw);
}
