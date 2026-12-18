import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { occluderMesh } from '../../godot/scene/occluder';
import { fireSceneRender } from '../testing/fireSceneRender';
import { manualCameraAt } from '../testing/renderScene';
import { rootViewportDescription, probeCaptureDescription } from '../viewportRender/viewportDescription';
import { drawWorld } from '../viewportRender/worldRender';
import { NO_VISIBILITY_RANGE } from '../../godot/rendering/visibilityRange';
import { registerVisibilityInstance, type VisibilityInstance } from '../visibilityRange/visibilityScene';
import { registerOccluder } from './sceneOccluders';
import { occludeInstances } from './viewOcclusion';
import { cpuOnlyRenderer, profiledWindow, stepCpuMs } from '../frameProfile/frameProfile.testkit';

const CULLING = rootViewportDescription(null);
CULLING.occlusionCulling = { isEnabled: true, raysPerThread: 512, isJittered: false };

/** A scene with a 20x20 wall at z = 0 between the camera on +z and the space behind it. */
function walledScene(): THREE.Scene {
  const scene = new THREE.Scene();
  const wall = new THREE.Group();
  scene.add(wall);
  scene.updateMatrixWorld();
  registerOccluder(scene, { mesh: occluderMesh({ kind: 'quad', size: { x: 20, y: 20 } }), object: wall });
  return scene;
}

/** An instance whose world AABB is a unit cube at `z` on the axis. */
function cubeAt(z: number, ignoresOcclusionCulling = false): VisibilityInstance {
  return {
    links: { path: null, parentPath: null, order: [], hasRange: false },
    range: NO_VISIBILITY_RANGE,
    isPlaced: true,
    isIndexed: true,
    isOccluded: false,
    occlusionTimeout: 0,
    ignoresOcclusionCulling,
    worldBox(target) {
      target.setFromCenterAndSize(new THREE.Vector3(0, 0, z), new THREE.Vector3(1, 1, 1));
    },
    apply() {},
  };
}

/** Renders `scene` from z = 10 into a 256x144 target, under `viewport`. */
function render(scene: THREE.Scene, viewport = CULLING): void {
  const target = new THREE.WebGLRenderTarget(256, 144);
  drawWorld({ viewport, shadowAtlas: null, canvasView: null }, () =>
    fireSceneRender(scene, manualCameraAt({ x: 0, y: 0, z: 10 }), target)
  );
}

describe('the occlusion cull of a render (renderer_scene_cull.cpp:2850)', () => {
  it('hides an instance behind an occluder', () => {
    const scene = walledScene();
    const hidden = cubeAt(-5);
    registerVisibilityInstance(scene, hidden);
    render(scene);
    expect(hidden.isOccluded).toBe(true);
  });

  it('shows an instance in front of the occluder', () => {
    const scene = walledScene();
    const shown = cubeAt(5);
    registerVisibilityInstance(scene, shown);
    render(scene);
    expect(shown.isOccluded).toBe(false);
  });

  it('shows an instance that ignores occlusion culling', () => {
    const scene = walledScene();
    const ignoring = cubeAt(-5, true);
    registerVisibilityInstance(scene, ignoring);
    render(scene);
    expect(ignoring.isOccluded).toBe(false);
  });

  it('hides nothing in a viewport that does not cull by occlusion', () => {
    const scene = walledScene();
    const behind = cubeAt(-5);
    registerVisibilityInstance(scene, behind);
    render(scene, CULLING);
    render(scene, rootViewportDescription(null));
    expect(behind.isOccluded).toBe(false);
  });

  it('hides nothing in a reflection probe capture (renderer_scene_cull.cpp:3326)', () => {
    const scene = walledScene();
    const behind = cubeAt(-5);
    registerVisibilityInstance(scene, behind);
    render(scene, probeCaptureDescription(CULLING));
    expect(behind.isOccluded).toBe(false);
  });
});

describe('the occlusion cull in a frame profile', () => {
  it('times the cast and the cull as the Occlusion culling step', () => {
    const scene = walledScene();
    const renderer = cpuOnlyRenderer();
    const camera = manualCameraAt({ x: 0, y: 0, z: 10 });
    const target = new THREE.WebGLRenderTarget(256, 144);
    const instances = new Map([[cubeAt(-5), null]]);

    const stats = profiledWindow(
      renderer,
      () => 0,
      () =>
        drawWorld({ viewport: CULLING, shadowAtlas: null, canvasView: null }, () =>
          occludeInstances(scene, instances, camera, target, renderer)
        )
    );

    expect(stepCpuMs(stats).map(([step]) => step)).toContain('Occlusion culling');
  });
});
