import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeTestRenderer } from '../testing/nodeTestRenderer.js';
import {
  cameraVisibleLayersOf,
  setShadowPassHooks,
  shadowPassHooks,
} from '../shaders/shadows/shadowPassHooks.js';
import { installPreviewerShadowPass } from './previewerShadowPass.js';
import { drawAsProbeCapture, drawAsView } from './testing/worldRenders.js';
import { setCameraCullMask } from './visualLayers.js';

describe('the camera layers a shader reads in the previewer', () => {
  const plainHooks = shadowPassHooks();
  beforeEach(async () => installPreviewerShadowPass((await nodeTestRenderer()).renderer));
  afterEach(() => setShadowPassHooks(plainHooks));

  function cameraOnLayer2(): THREE.Camera {
    const camera = new THREE.PerspectiveCamera();
    setCameraCullMask(camera, 2);
    return camera;
  }

  it('are its cull mask in a view', () => {
    let layers = 0;
    drawAsView(() => {
      layers = cameraVisibleLayersOf(cameraOnLayer2());
    });
    expect(layers).toBe(2);
  });

  it('are every layer in a reflection probe capture (renderer_scene_cull.cpp:3709)', () => {
    let layers = 0;
    drawAsProbeCapture(
      { isInterior: false, hasShadows: true, isRealTime: false, meshLodThreshold: 1 },
      () => {
        layers = cameraVisibleLayersOf(cameraOnLayer2());
      }
    );
    expect(layers).toBe(0xffffffff);
  });
});
