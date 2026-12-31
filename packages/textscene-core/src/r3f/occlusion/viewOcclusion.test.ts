import * as THREE from 'three';
import { describe, expect, it, beforeEach } from 'vitest';
import { occluderMesh } from '../../godot/scene/occluder';
import { fireSceneRender } from '../testing/fireSceneRender';
import { manualCameraAt } from '../testing/renderScene';
import { rootViewportDescription, probeCaptureDescription } from '../viewportRender/viewportDescription';
import { drawWorld } from '../viewportRender/worldRender';
import { NO_VISIBILITY_RANGE } from '../../godot/rendering/visibilityRange';
import { registerVisibilityInstance, type VisibilityInstance } from '../visibilityRange/visibilityScene';
import { sceneOccluders } from './sceneOccluders';
import { registerSettlingOccluder, settleBuilds } from './sceneOccluders.testkit';
import { occludeInstances } from './viewOcclusion';
import { cpuOnlyRenderer, profiledWindow, stepCpuMs } from '../frameProfile/frameProfile.testkit';

const CULLING = rootViewportDescription(null);
CULLING.occlusionCulling = { isEnabled: true, raysPerThread: 512, isJittered: false };
const JITTERED = rootViewportDescription(null);
JITTERED.occlusionCulling = { isEnabled: true, raysPerThread: 512, isJittered: true };

/** A scene with a 20x20 wall at z = 0 between the camera on +z and the space behind it, built. */
async function walledScene(): Promise<THREE.Scene> {
  const scene = new THREE.Scene();
  const wall = new THREE.Group();
  scene.add(wall);
  scene.updateMatrixWorld();
  registerSettlingOccluder(scene, occluderMesh({ kind: 'quad', size: { x: 20, y: 20 } }), wall);
  sceneOccluders(scene)!.update();
  await settleBuilds();
  return scene;
}

interface OccludedFlags {
  ignoresOcclusionCulling: boolean;
  isVisible: boolean;
}

/** An instance whose world AABB is a unit cube at `z` on the axis. */
function cubeAt(
  z: number,
  { ignoresOcclusionCulling = false, isVisible = true }: Partial<OccludedFlags> = {}
): VisibilityInstance {
  return {
    links: { path: null, parentPath: null, order: [], hasRange: false },
    layers: 1,
    range: NO_VISIBILITY_RANGE,
    isPlaced: true,
    isIndexed: true,
    isOccluded: false,
    isVisible,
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
  it('hides an instance behind an occluder', async () => {
    const scene = await walledScene();
    const hidden = cubeAt(-5);
    registerVisibilityInstance(scene, hidden);
    render(scene);
    expect(hidden.isOccluded).toBe(true);
  });

  it('shows an instance in front of the occluder', async () => {
    const scene = await walledScene();
    const shown = cubeAt(5);
    registerVisibilityInstance(scene, shown);
    render(scene);
    expect(shown.isOccluded).toBe(false);
  });

  it('shows an instance that ignores occlusion culling', async () => {
    const scene = await walledScene();
    const ignoring = cubeAt(-5, { ignoresOcclusionCulling: true });
    registerVisibilityInstance(scene, ignoring);
    render(scene);
    expect(ignoring.isOccluded).toBe(false);
  });

  it('hides nothing in a viewport that does not cull by occlusion', async () => {
    const scene = await walledScene();
    const behind = cubeAt(-5);
    registerVisibilityInstance(scene, behind);
    render(scene, CULLING);
    render(scene, rootViewportDescription(null));
    expect(behind.isOccluded).toBe(false);
  });

  it('hides nothing in a reflection probe capture (renderer_scene_cull.cpp:3326)', async () => {
    const scene = await walledScene();
    const behind = cubeAt(-5);
    registerVisibilityInstance(scene, behind);
    render(scene, probeCaptureDescription(CULLING));
    expect(behind.isOccluded).toBe(false);
  });

  it('leaves the timeout of an instance out of view alone (renderer_scene_cull.cpp:2853)', async () => {
    const scene = await walledScene();
    const behindCamera = cubeAt(20);
    registerVisibilityInstance(scene, behindCamera);
    render(scene, JITTERED);
    expect(behindCamera.occlusionTimeout).toBe(0);
  });

  it('leaves the timeout of an instance the visibility cull hides alone', async () => {
    const scene = await walledScene();
    const hidden = cubeAt(5, { isVisible: false });
    registerVisibilityInstance(scene, hidden);
    render(scene, JITTERED);
    expect(hidden.occlusionTimeout).toBe(0);
  });

  it('counts one timeout frame for every camera', async () => {
    const scene = await walledScene();
    const shown = cubeAt(5);
    registerVisibilityInstance(scene, shown);
    render(scene, JITTERED);
    const seenByFirstCamera = shown.occlusionTimeout;
    render(scene, JITTERED);
    expect(shown.occlusionTimeout).toBe(seenByFirstCamera + 1);
  });
});

describe('the occlusion cull in a frame profile', () => {
  it('times the cast and the cull as the Occlusion culling step', async () => {
    const scene = await walledScene();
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

describe('occludeInstances', () => {
  let camera: ReturnType<typeof manualCameraAt>;
  beforeEach(() => {
    camera = manualCameraAt({ x: 0, y: 0, z: 10 });
  });

  it('clears the mark of an instance outside any viewport render', async () => {
    const scene = await walledScene();
    const marked = cubeAt(-5);
    marked.isOccluded = true;

    occludeInstances(scene, new Map([[marked, null]]), camera, null, cpuOnlyRenderer());

    expect(marked.isOccluded).toBe(false);
  });

  it('clears the mark of an instance in a scene with no occluder', () => {
    const marked = cubeAt(-5);
    marked.isOccluded = true;

    drawWorld({ viewport: CULLING, shadowAtlas: null, canvasView: null }, () =>
      occludeInstances(new THREE.Scene(), new Map([[marked, null]]), camera, null, cpuOnlyRenderer())
    );

    expect(marked.isOccluded).toBe(false);
  });

  it('occludes an instance behind the occluder of a scene it is given', async () => {
    const scene = await walledScene();
    const behind = cubeAt(-5);
    const target = new THREE.WebGLRenderTarget(256, 144);
    camera.updateMatrixWorld();
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

    drawWorld({ viewport: CULLING, shadowAtlas: null, canvasView: null }, () =>
      occludeInstances(scene, new Map([[behind, null]]), camera, target, cpuOnlyRenderer())
    );

    expect(behind.isOccluded).toBe(true);
  });

  it('occludes nothing from an empty map', async () => {
    const scene = await walledScene();

    expect(() => occludeInstances(scene, new Map(), camera, null, cpuOnlyRenderer())).not.toThrow();
  });
});
