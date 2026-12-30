import { afterEach, describe, it, expect, vi } from 'vitest';
import * as THREE from 'three';
import { directionalShadowUserData, type DirectionalShadowDeclaration } from './declaration';
import {
  fitSceneDirectionalShadows,
  releaseSceneLights,
  sceneSplitsHold,
} from './fitSceneDirectionalShadows';
import { isDropped } from './droppedLight';
import { sceneLights } from './lightLists';
import { directionalShadowOf } from './directionalShadowRow';
import { attachSplitSun, splitSunOf } from './splitSun';
import { NO_SHADOW_FADE } from './splitShadow';
import { setShadowPassHooks, shadowPassHooks } from '../shadowPassHooks';
import { directionalShadowAtlasDepth } from './shadowAtlas';

const DECLARATION: DirectionalShadowDeclaration = {
  maxDistance: 80,
  pancakeSize: 20,
  flattensNearCasters: true,
  fadeStart: 0.8,
  depthBias: -0.002,
  casterBias: 0,
  normalBias: 2,
  transmittanceBias: 0,
  filterRadius: 2,
  softShadowAngle: 0,
  drawsSoftShadow: false,
  splitCount: 1,
  splitOffsets: [0.1, 0.2, 0.5],
  blendSplits: false,
  sharesAtlas: true,
};

function viewingCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 4000);
  camera.position.set(0, 10, 40);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return camera;
}

function sceneWithSun(options: {
  declared: boolean;
  casts: boolean;
  splitCount?: number;
  flattensNearCasters?: boolean;
  casterBias?: number;
}): {
  scene: THREE.Scene;
  light: THREE.DirectionalLight;
} {
  const scene = new THREE.Scene();
  const light = new THREE.DirectionalLight(0xff8000, 3);
  light.position.set(10, 20, 5);
  light.castShadow = options.casts;
  if (options.declared) {
    light.userData = directionalShadowUserData({
      ...DECLARATION,
      splitCount: options.splitCount ?? 1,
      flattensNearCasters: options.flattensNearCasters ?? DECLARATION.flattensNearCasters,
      casterBias: options.casterBias ?? DECLARATION.casterBias,
    });
  }
  scene.add(light, light.target);
  // `WebGLRenderer.render` updates the world matrices before the hook that runs the fit.
  scene.updateMatrixWorld();
  return { scene, light };
}

/** A shadow camera as three constructs it, before anything fits it. */
const UNFITTED = new THREE.DirectionalLight().shadow.camera;

/** One render's fit, handed the scene walk the fitter makes before it. */
function fitRender(scene: THREE.Scene, camera: THREE.Camera): void {
  fitSceneDirectionalShadows(scene, camera, sceneLights(scene));
}

/** The left edge of the first split's box, or null for a light that drew no splits. */
function firstSplitLeft(light: THREE.DirectionalLight): number | null {
  return splitSunOf(light)?.shadow.getCamera(0).left ?? null;
}

describe('fitSceneDirectionalShadows', () => {
  it.each([
    { splitCount: 1, blendSplits: false, orthogonal: false },
    { splitCount: 2, blendSplits: false, orthogonal: false },
    { splitCount: 4, blendSplits: false, orthogonal: false },
    { splitCount: 4, blendSplits: true, orthogonal: false },
    { splitCount: 2, blendSplits: true, orthogonal: true },
  ])('updates the same split records across fits, case %#', ({ splitCount, blendSplits, orthogonal }) => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    light.userData = directionalShadowUserData({ ...DECLARATION, splitCount, blendSplits });
    const camera = orthogonal ? new THREE.OrthographicCamera(-2, 2, 1, -1, 0.1, 100) : viewingCamera();
    fitRender(scene, camera);
    const { shadow } = splitSunOf(light)!;
    const { fade } = shadow;
    const slots = shadow._cascadeData.slice();
    const cameras = slots.map((_, index) => shadow.getCamera(index));
    camera.far = 30;
    camera.updateProjectionMatrix();
    fitRender(scene, camera);
    expect(shadow.fade).toBe(fade);
    expect(shadow.fade.to).toBe(30);
    slots.forEach((slot, index) => {
      expect(shadow._cascadeData[index]).toBe(slot);
      expect(shadow.getCamera(index)).toBe(cameras[index]);
    });
    expect(slots[3]!.x).toBe(30);
  });

  it('keeps all four split records when only a later split has no finite box', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    fitRender(scene, camera);
    const { shadow } = splitSunOf(light)!;
    const slots = shadow._cascadeData.map((slot) => slot.clone());
    const projections = slots.map((_, index) => shadow.getCamera(index).projectionMatrix.clone());
    const volumes = slots.map((_, index) => shadow.getFrustum(index).planes.map((plane) => plane.clone()));
    light.userData = directionalShadowUserData({
      ...DECLARATION,
      splitCount: 4,
      splitOffsets: [0.35, 0.6, Number.NaN],
    });
    fitRender(scene, camera);
    expect(shadow.fade).toBe(NO_SHADOW_FADE);
    expect(shadow._cascadeData).toEqual(slots);
    projections.forEach((projection, index) => {
      expect(shadow.getCamera(index).projectionMatrix.equals(projection)).toBe(true);
      expect(shadow.getFrustum(index).planes).toEqual(volumes[index]);
    });
  });

  it('keeps separate fades for two lights and for a nested camera', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const second = sceneWithSun({ declared: true, casts: true }).light;
    second.userData = directionalShadowUserData({ ...DECLARATION, maxDistance: 60 });
    scene.add(second, second.target);
    const outer = viewingCamera();
    const inner = viewingCamera();
    inner.far = 25;
    inner.updateProjectionMatrix();
    fitRender(scene, outer);
    const { fade } = splitSunOf(light)!.shadow;
    const other = splitSunOf(second)!.shadow.fade;
    fitRender(scene, inner);
    expect(splitSunOf(light)!.shadow.fade.to).toBe(25);
    expect(fade.to).toBe(80);
    expect(other.to).toBe(60);
    fitRender(scene, outer);
    expect(splitSunOf(light)!.shadow.fade).toBe(fade);
    expect(splitSunOf(second)!.shadow.fade).toBe(other);
  });

  it('projects a still split once and projects it again after the view changes its size', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    const split = attachSplitSun(light).shadow.getCamera(2);
    const updates = vi.spyOn(split, 'updateProjectionMatrix');
    fitRender(scene, camera);
    const projection = split.projectionMatrix.clone();
    fitRender(scene, camera);
    expect(updates).toHaveBeenCalledTimes(1);
    camera.fov -= 10;
    camera.updateProjectionMatrix();
    fitRender(scene, camera);
    expect(updates).toHaveBeenCalledTimes(2);
    expect(split.projectionMatrix.equals(projection)).toBe(false);
  });

  it('fits a declared, casting orthogonal light to the camera, through a sun with one split', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    const shadow = splitSunOf(light)!.shadow;
    const shadowCamera = shadow.getCamera(0);
    expect(shadow.splitCount).toBe(1);
    expect(shadowCamera.right - shadowCamera.left).toBeGreaterThan(80);
    const depth = shadowCamera.far - shadowCamera.near;
    expect(shadow.depthBiases.x).toBeCloseTo(-DECLARATION.depthBias * depth, 12);
  });

  it('culls in a caster a thousand units towards the light, as Godot’s cull reaches past the box', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    const towardsLight = light.position.clone().normalize().multiplyScalar(1000);
    const caster = new THREE.Box3().setFromCenterAndSize(towardsLight, new THREE.Vector3(1, 1, 1));
    expect(splitSunOf(light)!.shadow.holdsBox(caster)).toBe(true);
  });

  it('culls a caster past the far side of the box (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    const awayFromLight = light.position.clone().normalize().multiplyScalar(-1000);
    const caster = new THREE.Box3().setFromCenterAndSize(awayFromLight, new THREE.Vector3(1, 1, 1));
    expect(splitSunOf(light)!.shadow.holdsBox(caster)).toBe(false);
  });

  it('flattens casters nearer the light than the box as the light declares', () => {
    const flattens = [true, false].map((flattensNearCasters) => {
      const { scene, light } = sceneWithSun({ declared: true, casts: true, flattensNearCasters });
      fitRender(scene, viewingCamera());
      return splitSunOf(light)!.shadow.flattensNearCasters;
    });
    expect(flattens).toEqual([true, false]);
  });

  it('biases the casters as the light declares', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, casterBias: 0.005 });
    fitRender(scene, viewingCamera());
    expect(splitSunOf(light)!.shadow.casterBias).toBe(0.005);
  });

  it('marks the first drawn light as the one a shadowmask in mode Only fills', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    expect(splitSunOf(light)!.shadow.isDrawnFirst).toBe(true);
  });

  it('gives the light’s row its declared kernel radius', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    light.userData = directionalShadowUserData({ ...DECLARATION, splitCount: 1, filterRadius: 3.5 });
    fitRender(scene, viewingCamera());
    expect(directionalShadowOf(light)?.softShadowScale).toBe(3.5);
  });

  it('leaves a light without a declaration alone', () => {
    const { scene, light } = sceneWithSun({ declared: false, casts: true });
    fitRender(scene, viewingCamera());
    expect(light.shadow.camera.left).toBe(UNFITTED.left);
    expect(light.shadow.camera.far).toBe(UNFITTED.far);
    expect(light.shadow.bias).toBe(0);
  });

  it('leaves a declared light that casts no shadow alone (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: false, splitCount: 4 });
    fitRender(scene, viewingCamera());
    expect(light.shadow.camera.left).toBe(UNFITTED.left);
    expect(splitSunOf(light)).toBeNull();
  });

  it('fits nothing for a camera without a depth range (error case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, new THREE.Camera());
    expect(light.shadow.camera.left).toBe(UNFITTED.left);
    expect(splitSunOf(light)).toBeNull();
  });

  it('follows the camera when it moves', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    const camera = viewingCamera();
    fitRender(scene, camera);
    const before = firstSplitLeft(light)!;
    camera.position.x += 500;
    camera.updateMatrixWorld();
    fitRender(scene, camera);
    expect(firstSplitLeft(light)).not.toBeCloseTo(before, 3);
  });
});

describe('fitSceneDirectionalShadows with splits', () => {
  it('shades a split light through a sun that takes its colour and intensity', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    const sun = splitSunOf(light);
    expect(sun?.color.getHex()).toBe(0xff8000);
    expect(sun?.intensity).toBe(3);
    expect(sun?.castShadow).toBe(true);
  });

  it('hides the declared light from the render and keeps its layers on the sun', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    fitRender(scene, camera);
    expect(light.layers.test(camera.layers)).toBe(false);
    expect(splitSunOf(light)?.layers.test(camera.layers)).toBe(true);
  });

  it('points the sun from the light’s target towards the light, as three points the light', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 2 });
    fitRender(scene, viewingCamera());
    const direction = new THREE.Vector3().setFromMatrixPosition(splitSunOf(light)!.matrixWorld);
    expect(direction.toArray()).toEqual([10, 20, 5]);
  });

  it('rolls each split camera with the light’s own Y axis, as Godot fits on the light’s basis', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 2 });
    light.rotation.set(0, 0, Math.PI);
    scene.updateMatrixWorld();
    fitRender(scene, viewingCamera());
    const lightY = new THREE.Vector3().setFromMatrixColumn(light.matrixWorld, 1);
    const cameraY = new THREE.Vector3().setFromMatrixColumn(
      splitSunOf(light)!.shadow.getCamera(1).matrixWorld,
      1
    );
    expect(cameraY.dot(lightY)).toBeGreaterThan(0);
  });

  it('keeps the sun’s direction through a scene update (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    scene.updateMatrixWorld(true);
    const direction = new THREE.Vector3().setFromMatrixPosition(splitSunOf(light)!.matrixWorld);
    expect(direction.toArray()).toEqual([10, 20, 5]);
  });

  it('attaches one sun however often it fits', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    fitRender(scene, viewingCamera());
    expect(light.children).toHaveLength(1);
  });

  it('fits one camera per split, nearest the narrowest', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    const shadow = splitSunOf(light)!.shadow;
    const widths = [0, 1, 2, 3].map((split) => shadow.getCamera(split).right - shadow.getCamera(split).left);
    expect([...widths].sort((a, b) => a - b)).toEqual(widths);
  });

  it('writes each split’s far end into its slot', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    const ends = splitSunOf(light)!.shadow._cascadeData.map((slot) => slot.x);
    [8.045, 16.04, 40.025, 80].forEach((end, i) => expect(ends[i]).toBeCloseTo(end, 9));
  });

  it('writes the depth and the depth bias of each split’s box into the slot of the split', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    const { shadow } = splitSunOf(light)!;
    for (let slot = 0; slot < 4; slot++) {
      const { near, far } = shadow.getCamera(slot);
      expect(shadow.zRanges.getComponent(slot)).toBeCloseTo(far - near, 9);
      expect(shadow.depthBiases.getComponent(slot)).toBeCloseTo(-DECLARATION.depthBias * (far - near), 12);
    }
  });

  it('writes each split’s range start, which the blocker search reads', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    const { godotRangeBegins } = splitSunOf(light)!.shadow;
    expect(godotRangeBegins.toArray().every(Number.isFinite)).toBe(true);
    expect(godotRangeBegins.x).not.toBe(godotRangeBegins.w);
  });

  it('keeps the sun, with one split, when the light goes orthogonal', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    fitRender(scene, camera);
    const sun = splitSunOf(light);
    light.userData = directionalShadowUserData(DECLARATION);
    fitRender(scene, camera);
    expect(splitSunOf(light)).toBe(sun);
    expect(sun!.shadow.splitCount).toBe(1);
    expect(light.layers.test(camera.layers)).toBe(false);
  });

  it('attaches no sun while no split gets a finite box (error case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    camera.projectionMatrixInverse.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    fitRender(scene, camera);
    expect(splitSunOf(light)).toBeNull();
    expect(light.layers.test(camera.layers)).toBe(true);
  });

  it('keeps the last fitted splits through a fit that fails (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    fitRender(scene, camera);
    const fitted = splitSunOf(light)!.shadow.getCamera(0).left;
    camera.projectionMatrixInverse.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    fitRender(scene, camera);
    expect(splitSunOf(light)!.shadow.getCamera(0).left).toBe(fitted);
  });

  it('hands the light its own shading back when it stops casting (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    light.castShadow = false;
    fitRender(scene, viewingCamera());
    expect(splitSunOf(light)).toBeNull();
  });
});

describe('sceneSplitsHold', () => {
  const AT_ORIGIN = new THREE.Box3(new THREE.Vector3(-0.5, -0.5, -0.5), new THREE.Vector3(0.5, 0.5, 0.5));

  it("holds a box inside a split this render's fit placed", () => {
    const { scene } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    expect(sceneSplitsHold(scene, AT_ORIGIN)).toBe(true);
  });

  it('holds nothing in a scene the fit has not reached (error case)', () => {
    const { scene } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    expect(sceneSplitsHold(new THREE.Scene(), AT_ORIGIN)).toBe(false);
  });

  it('holds nothing once the light stops casting (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    light.castShadow = false;
    fitRender(scene, viewingCamera());
    expect(sceneSplitsHold(scene, AT_ORIGIN)).toBe(false);
  });
});

describe('releaseSceneLights', () => {
  it('releases every split sun in the scene', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    releaseSceneLights(scene);
    expect(splitSunOf(light)).toBeNull();
    expect(light.layers.isEnabled(0)).toBe(true);
  });

  it('hands every dropped light its layers back', () => {
    const scene = new THREE.Scene();
    for (let i = 0; i < 8; i++) addDeclaredLight(scene);
    const ninth = addDeclaredLight(scene);
    fitted(scene);
    releaseSceneLights(scene);
    expect(isDropped(ninth)).toBe(false);
    expect(ninth.layers.isEnabled(0)).toBe(true);
  });

  it('leaves a scene without split suns as it is (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    releaseSceneLights(scene);
    expect(light.children).toHaveLength(0);
    expect(light.layers.isEnabled(0)).toBe(true);
  });

  it('leaves an undeclared light’s layers alone (error case)', () => {
    const { scene, light } = sceneWithSun({ declared: false, casts: true });
    light.layers.set(3);
    releaseSceneLights(scene);
    expect(light.layers.mask).toBe(1 << 3);
  });
});

describe('fitSceneDirectionalShadows fades', () => {
  it('fades an orthogonal light through its sun, over the far end of its slice', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    fitRender(scene, viewingCamera());
    const { fade } = splitSunOf(light)!.shadow;
    expect(fade.from).toBeCloseTo(DECLARATION.maxDistance * DECLARATION.fadeStart, 12);
    expect(fade.to).toBe(DECLARATION.maxDistance);
  });

  it('fades a split light through its sun, over the far end of its last split', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    fitRender(scene, viewingCamera());
    const lastSplitEnd = splitSunOf(light)!.shadow._cascadeData[3]!.x;
    expect(splitSunOf(light)!.shadow.fade).toEqual({
      from: expect.closeTo(lastSplitEnd * DECLARATION.fadeStart, 12),
      to: lastSplitEnd,
    });
    expect(lastSplitEnd).toBe(DECLARATION.maxDistance);
  });

  it('keeps fading a split light that goes orthogonal through its sun (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 2 });
    const camera = viewingCamera();
    fitRender(scene, camera);
    light.userData = directionalShadowUserData({ ...DECLARATION, maxDistance: 50 });
    fitRender(scene, camera);
    expect(splitSunOf(light)!.shadow.fade.to).toBe(50);
  });

  it('ends the fade at a camera far plane nearer than the max distance (edge case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true });
    const camera = viewingCamera();
    camera.far = 50;
    camera.updateProjectionMatrix();
    fitRender(scene, camera);
    const { fade } = splitSunOf(light)!.shadow;
    expect(fade.to).toBe(50);
    expect(fade.from).toBeCloseTo(50 * DECLARATION.fadeStart, 12);
  });

  it('unfades a sun whose next fit gets no finite box (error case)', () => {
    const { scene, light } = sceneWithSun({ declared: true, casts: true, splitCount: 4 });
    const camera = viewingCamera();
    fitRender(scene, camera);
    camera.projectionMatrixInverse.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    fitRender(scene, camera);
    expect(splitSunOf(light)!.shadow.fade).toBe(NO_SHADOW_FADE);
  });
});

/**
 * The lights `WebGLRenderer.projectObject` hands `WebGLLights.setup`: visible pre-order, a light
 * only where the camera's layers include it, and the children of any visible object (three r187
 * `WebGLRenderer.js:1873-1897`).
 */
function threeRenderLights(
  object: THREE.Object3D,
  camera: THREE.Camera,
  lights: THREE.Light[] = []
): THREE.Light[] {
  if (!object.visible) return lights;
  const light = object as THREE.Light;
  if (light.isLight && object.layers.test(camera.layers)) lights.push(light);
  for (const child of object.children) threeRenderLights(child, camera, lights);
  return lights;
}

/** A declared, casting light, added to `scene` with its target. */
function addDeclaredLight(
  scene: THREE.Scene,
  overrides: Partial<DirectionalShadowDeclaration> = {}
): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight();
  light.position.set(10, 20, 5);
  light.castShadow = true;
  light.userData = directionalShadowUserData({ ...DECLARATION, ...overrides });
  scene.add(light, light.target);
  return light;
}

function fitted(scene: THREE.Scene): void {
  scene.updateMatrixWorld();
  fitRender(scene, viewingCamera());
}

/** The shadow of the sun that shades for `light`. */
function sunShadow(light: THREE.DirectionalLight) {
  return splitSunOf(light)!.shadow;
}

describe('fitSceneDirectionalShadows atlas shares', () => {
  it('gives the only shadowed light the whole atlas', () => {
    const scene = new THREE.Scene();
    const light = addDeclaredLight(scene);
    fitted(scene);
    expect(sunShadow(light).mapSize.toArray()).toEqual([4096, 4096]);
    expect(sunShadow(light).getFrameExtents().toArray()).toEqual([1, 1]);
  });

  it('gives each of two orthogonal lights half the atlas width at full height', () => {
    const scene = new THREE.Scene();
    const lights = [addDeclaredLight(scene), addDeclaredLight(scene)];
    fitted(scene);
    for (const light of lights) expect(sunShadow(light).mapSize.toArray()).toEqual([2048, 4096]);
    expect(sunShadow(lights[1]!).getViewport(0).toArray()).toEqual([1, 0, 1, 1]);
  });

  it('counts the texels of an orthogonal light against the larger side of its share', () => {
    // `light_storage.cpp:2620`: MAX(2048, 4096), so the normal bias keeps its size alone.
    const alone = new THREE.Scene();
    const single = addDeclaredLight(alone);
    fitted(alone);
    const shared = new THREE.Scene();
    const [first] = [addDeclaredLight(shared), addDeclaredLight(shared)];
    fitted(shared);
    expect(sunShadow(first!)._cascadeData[0]!.z).toBeCloseTo(sunShadow(single)._cascadeData[0]!.z, 12);
  });

  it('lays each of two split lights’ splits out inside its own share', () => {
    const scene = new THREE.Scene();
    const lights = [addDeclaredLight(scene, { splitCount: 4 }), addDeclaredLight(scene, { splitCount: 4 })];
    fitted(scene);
    for (const light of lights) {
      expect(sunShadow(light).mapSize.toArray()).toEqual([1024, 2048]);
      expect(sunShadow(light).getFrameExtents().toArray()).toEqual([4, 2]);
    }
    expect(sunShadow(lights[1]!).getViewport(0).toArray()).toEqual([2, 0, 1, 1]);
  });

  it('shares the atlas between an orthogonal and a split light', () => {
    const scene = new THREE.Scene();
    const orthogonal = addDeclaredLight(scene);
    const split = addDeclaredLight(scene, { splitCount: 2 });
    fitted(scene);
    expect(sunShadow(orthogonal).mapSize.toArray()).toEqual([2048, 4096]);
    expect(sunShadow(split).mapSize.toArray()).toEqual([2048, 2048]);
  });

  it('draws every shadowed light into the one atlas that every material samples', () => {
    const scene = new THREE.Scene();
    const lights = [
      addDeclaredLight(scene),
      addDeclaredLight(scene, { splitCount: 2 }),
      addDeclaredLight(scene),
    ];
    fitted(scene);
    for (const light of lights) {
      expect(sunShadow(light).map?.depthTexture).toBe(directionalShadowAtlasDepth());
    }
  });

  it('asks three for the atlas’s own size from every share, so none resizes it (edge case)', () => {
    // three resizes a map whose size no longer matches `mapSize` × the frame extents (r187
    // `WebGLShadowMap.js:281-285`).
    const scene = new THREE.Scene();
    const lights = [
      addDeclaredLight(scene, { splitCount: 4 }),
      addDeclaredLight(scene),
      addDeclaredLight(scene),
    ];
    fitted(scene);
    for (const light of lights) {
      const shadow = sunShadow(light);
      expect(shadow.mapSize.clone().multiply(shadow.getFrameExtents()).toArray()).toEqual([4096, 4096]);
    }
  });

  it('leaves a light that lights only the sky out of the count, and unfitted (edge case)', () => {
    const scene = new THREE.Scene();
    const skyOnly = addDeclaredLight(scene, { sharesAtlas: false, splitCount: 4 });
    const light = addDeclaredLight(scene);
    fitted(scene);
    expect(sunShadow(light).mapSize.toArray()).toEqual([4096, 4096]);
    expect(skyOnly.shadow.camera.left).toBe(UNFITTED.left);
    expect(splitSunOf(skyOnly)).toBeNull();
  });

  it('leaves a hidden light out of the count (edge case)', () => {
    const scene = new THREE.Scene();
    const hidden = addDeclaredLight(scene);
    hidden.visible = false;
    const light = addDeclaredLight(scene);
    fitted(scene);
    expect(sunShadow(light).mapSize.toArray()).toEqual([4096, 4096]);
  });
});

/** `count` declared, casting lights with four splits each, added to `scene` in order. */
function addSplitLights(scene: THREE.Scene, count: number): THREE.DirectionalLight[] {
  return Array.from({ length: count }, () => addDeclaredLight(scene, { splitCount: 4 }));
}

describe('fitSceneDirectionalShadows past Godot’s eighth light', () => {
  it('gives a split sun to the first eight lights only, and drops the ninth', () => {
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 9);
    fitted(scene);
    expect(lights.slice(0, 8).every((light) => splitSunOf(light) !== null)).toBe(true);
    expect(splitSunOf(lights[8]!)).toBeNull();
    expect(isDropped(lights[8]!)).toBe(true);
  });

  it('keeps the ninth light out of the lights three renders', () => {
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 9);
    fitted(scene);
    const rendered = threeRenderLights(scene, viewingCamera());
    expect(rendered).toEqual(lights.slice(0, 8).map(splitSunOf));
  });

  it('drops a ninth light even when the eight before it cast no shadow (edge case)', () => {
    const scene = new THREE.Scene();
    for (let i = 0; i < 8; i++) addDeclaredLight(scene, { sharesAtlas: false });
    const ninth = addDeclaredLight(scene, { splitCount: 4 });
    fitted(scene);
    expect(isDropped(ninth)).toBe(true);
  });

  it('hides the sun of a light that falls past the eighth (edge case)', () => {
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 9);
    lights[0]!.visible = false;
    fitted(scene);
    expect(threeRenderLights(scene, viewingCamera())).toContain(splitSunOf(lights[8]!));
    lights[0]!.visible = true;
    fitted(scene);
    expect(threeRenderLights(scene, viewingCamera())).toEqual(lights.slice(0, 8).map(splitSunOf));
  });

  it('puts a dropped light back when a light before it hides (edge case)', () => {
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 9);
    fitted(scene);
    lights[0]!.visible = false;
    fitted(scene);
    expect(isDropped(lights[8]!)).toBe(false);
    expect(splitSunOf(lights[8]!)).not.toBeNull();
  });

  it('releases the sun of a hidden light, which three does not render (edge case)', () => {
    const scene = new THREE.Scene();
    const [light] = addSplitLights(scene, 1);
    fitted(scene);
    light!.visible = false;
    fitted(scene);
    expect(splitSunOf(light!)).toBeNull();
    expect(isDropped(light!)).toBe(false);
  });

  it('keeps every sun and drop through renders by cameras on different layers (edge case)', () => {
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 9);
    scene.updateMatrixWorld();
    const otherLayer = viewingCamera();
    otherLayer.layers.set(5);
    fitRender(scene, viewingCamera());
    const suns = lights.map(splitSunOf);
    fitRender(scene, otherLayer);
    fitRender(scene, viewingCamera());
    expect(lights.map(splitSunOf)).toEqual(suns);
    expect(lights.map(isDropped)).toEqual([...Array<boolean>(8).fill(false), true]);
  });

  it('drops nothing while a scene draws eight lights', () => {
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 8);
    fitted(scene);
    expect(lights.some(isDropped)).toBe(false);
  });

  it('leaves an undeclared ninth light alone (error case)', () => {
    const scene = new THREE.Scene();
    addSplitLights(scene, 8);
    const undeclared = new THREE.DirectionalLight();
    scene.add(undeclared);
    fitted(scene);
    expect(isDropped(undeclared)).toBe(false);
    expect(undeclared.layers.isEnabled(0)).toBe(true);
  });
});

describe('fitSceneDirectionalShadows through a camera mask', () => {
  const plainHooks = shadowPassHooks();
  afterEach(() => setShadowPassHooks(plainHooks));

  function viewOf(cullMask: number): THREE.PerspectiveCamera {
    const camera = viewingCamera();
    camera.userData.cullMask = cullMask;
    return camera;
  }

  /** Two casting suns with four splits, on layers 1 and 2. */
  function twoSuns() {
    setShadowPassHooks({
      ...plainHooks,
      layers: (object) => object.userData.layers ?? 1,
      cameraMask: (camera) => camera.userData.cullMask,
    });
    const scene = new THREE.Scene();
    const lights = addSplitLights(scene, 2);
    lights[1]!.userData.layers = 2;
    scene.updateMatrixWorld();
    const render = (camera: THREE.Camera) => {
      fitSceneDirectionalShadows(scene, camera, sceneLights(scene, camera));
      return threeRenderLights(scene, camera);
    };
    return { scene, lights, render };
  }

  it('renders the lights on the mask alone, and gives one the whole atlas', () => {
    const { scene, lights, render } = twoSuns();
    render(viewOf(3));
    const shared = sunShadow(lights[1]!).mapSize.x;
    expect(render(viewOf(2))).toEqual([splitSunOf(lights[1]!)]);
    expect(sunShadow(lights[1]!).mapSize.x).toBeGreaterThan(shared);
    releaseSceneLights(scene);
    expect(lights.map(({ layers }) => layers.mask)).toEqual([1, 1]);
  });

  it('keeps each split sun while two cameras with other masks take turns', () => {
    const { lights, render } = twoSuns();
    const cameras = [viewOf(1), viewOf(2)];
    cameras.forEach(render);
    const suns = lights.map(splitSunOf);
    expect(cameras.map((camera) => render(camera).map(({ uuid }) => uuid))).toEqual(
      suns.map((sun) => [sun!.uuid])
    );
  });

  it('renders no light through an empty mask (edge case)', () => {
    const { render } = twoSuns();
    expect(render(viewOf(0))).toEqual([]);
  });
});
