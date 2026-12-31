import * as THREE from 'three';
import { renderUnderWay } from '../viewportRender/worldRender.js';
import { withFrameStep } from '../frameProfile/frameProfile';
import {
  createDepthPrepass,
  type DepthPrepass,
  type DepthPrepassOptions,
} from '../../shaders/pipeline/depthPrepass';

/** The project renderer's prepass of a scene, timed as the frame profile's "Depth prepass" step. */
export function createSceneDepthPrepass(
  options: Pick<DepthPrepassOptions, 'renderingMethod' | 'isEnabled' | 'disabledVendors'> = {}
): DepthPrepass {
  return createDepthPrepass({
    ...options,
    timed,
    timedNormals: (renderer, draw) => withFrameStep(renderer, 'Normal-roughness prepass', draw),
    isProbeCapture: () => !!renderUnderWay()?.probeCapture,
  });
}

/** @perFrame */
function timed(renderer: THREE.WebGLRenderer, draw: () => void): void {
  withFrameStep(renderer, 'Depth prepass', draw);
}
