import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import { frustumForAspect, inverse } from '../../../godot/math/projection.js';
import { renderInGodotRows } from '../../pipeline/godotRows.js';
import { directionalShadowUserData } from './declaration.js';
import { directionalShadowDeclaration } from './godotShadowDeclaration.js';
import {
  fitSceneDirectionalShadows,
  releaseSceneLights,
  sceneSplitsHold,
} from './fitSceneDirectionalShadows.js';
import { sceneLights } from './lightLists.js';
import { splitSunOf } from './splitSun.js';
import { shadowCameraMask } from '../casterVolume.js';
import { installMaskHost, withMask } from '../shadowPassHooks.testkit.js';

function perspective() {
  const view = new THREE.PerspectiveCamera(75, 4 / 3, 0.05, 4000);
  view.position.z = 6;
  return view;
}

// The camera, opaque meshes and light of the renderer consumer's counted scene.
function counted() {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight();
  sun.castShadow = true;
  sun.rotation.x = -Math.PI / 4;
  sun.position.set(0, 3, 0);
  sun.target.position.set(0, 2, -1);
  const box = new THREE.Mesh(new THREE.BoxGeometry());
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(0.5));
  sphere.position.x = 2;
  const behind = new THREE.Mesh(box.geometry);
  behind.position.z = 20;
  scene.add(sun, sun.target, box, sphere, behind);
  function fit(camera: THREE.Camera, mode: number, angle = 0, tighter = true, casterMask?: number) {
    sun.userData = directionalShadowUserData(
      directionalShadowDeclaration(
        {
          shadow_enabled: true,
          directional_shadow_mode: mode,
          light_angular_distance: angle,
          shadow_caster_mask: casterMask,
        },
        'forward_plus',
        2
      )
    );
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    fitSceneDirectionalShadows(scene, camera, sceneLights(scene, camera), tighter);
    return splitSunOf(sun)!.shadow;
  }
  return { scene, sun, box, sphere, behind, fit };
}

function draws(shadow: NonNullable<ReturnType<typeof splitSunOf>>['shadow'], mesh: THREE.Mesh) {
  let count = 0;
  for (let i = 0; i < 4; i++) if (mesh.intersectsFrustum(shadow.getFrustum(i))) count++;
  return count;
}

describe("Godot's directional caster planes", () => {
  // Individual opaque boxes from the moving shadow workload, measured with Viewport.get_render_info.
  it('uses the field of view of an offset frustum for centred splits, keeping the offset for visibility', () => {
    const { scene, sun, box, fit } = counted();
    const camera = perspective();
    camera.position.set(1, -1, -12);
    camera.rotation.y = 2.9;
    const projection = frustumForAspect(
      0.076,
      16 / 9,
      { x: 0.015, y: -0.006 },
      camera.near,
      camera.far,
      false
    );
    camera.projectionMatrix.fromArray(projection);
    camera.projectionMatrixInverse.fromArray(inverse(projection));
    sun.rotation.set(-0.46, 1.57, 0, 'YXZ');
    sun.target.position.set(0, 0, -1).applyQuaternion(sun.quaternion).add(sun.position);
    const count = (x: number, y: number, z: number) => {
      box.position.set(x, y, z);
      return [1, 2].map((mode) => draws(fit(camera, mode), box));
    };
    expect(count(1, 0, -6)).toEqual([1, 1]);
    expect(count(-39.585, 4.7, 14)).toEqual([1, 2]);
    expect(count(-20.475, 0, -3.4)).toEqual([1, 1]);
    expect(count(9.555, 4.7, -76.48)).toEqual([0, 0]);
    releaseSceneLights(scene);
  });

  it('takes the same side of a distant silhouette as a parallel orthogonal camera in real_t', () => {
    const { scene, sun, box, fit } = counted();
    const width = (9.38 * 16) / 9;
    const camera = new THREE.OrthographicCamera(-width, width, 9.38, -9.38, 0.05, 4000);
    camera.position.set(-3, 0, -9);
    camera.rotation.y = -0.31;
    sun.rotation.set(-0.91, -0.31, 0, 'YXZ');
    sun.target.position.set(0, 0, -1).applyQuaternion(sun.quaternion).add(sun.position);
    const count = (x: number, y: number, z: number) => {
      box.position.set(x, y, z);
      return [false, true].map((tight) => draws(fit(camera, 2, 0, tight), box));
    };
    expect(count(17.745, -6.58, -17.32)).toEqual([1, 0]);
    expect(count(23.205, 7.52, -34.72)).toEqual([1, 0]);
    expect(count(-9.555, -4.7, -45.16)).toEqual([1, 1]);
    expect(count(42.315, -2.82, -93.88)).toEqual([1, 0]);
    releaseSceneLights(scene);
  });

  it('keeps the same silhouettes when the game view turns clip Y for the draw', () => {
    const { scene, box, sphere, behind, fit } = counted();
    const view = perspective();
    const render = () => {
      const shadow = fit(view, 2);
      expect([box, sphere, behind].map((mesh) => draws(shadow, mesh))).toEqual([3, 3, 0]);
    };
    render();
    renderInGodotRows({ render } as unknown as THREE.WebGLRenderer, scene, view);
    render();
    releaseSceneLights(scene);
  });

  it('excludes a box touching the outer plane and follows its next pose', () => {
    const { scene, box, fit } = counted();
    const camera = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.05, 4000);
    camera.position.z = 6;
    box.position.x = 4.5;
    expect(draws(fit(camera, 2), box)).toBe(0);
    box.position.x = 4.49;
    expect(draws(fit(camera, 2), box)).toBe(1);
    releaseSceneLights(scene);
  });

  it('widens the slice for angular distance without keeping the object behind the camera', () => {
    const { scene, box, behind, fit } = counted();
    const view = perspective();
    const soft = fit(view, 2, 12);
    expect(draws(soft, box)).toBe(4);
    expect(draws(soft, behind)).toBe(0);
    expect(draws(fit(view, 2, 12, false), behind)).toBe(4);
    expect(draws(fit(view, 2, 12, true), behind)).toBe(0);
    expect(draws(fit(view, 2), box)).toBe(3);
    releaseSceneLights(scene);
  });

  it.each([
    [0, 1],
    [1, 2],
    [2, 3],
  ])('matches the opaque draws of shadow mode %i before and during the pass', (mode, total) => {
    const { scene, sun, box, sphere, behind, fit } = counted();
    const shadow = fit(perspective(), mode);
    const check = () => {
      expect(draws(shadow, box)).toBe(total);
      expect(draws(shadow, sphere)).toBe(total);
      expect(draws(shadow, behind)).toBe(0);
      expect(sceneSplitsHold(scene, new THREE.Box3().setFromObject(behind))).toBe(false);
    };
    check();
    shadow.updateMatrices(sun);
    check();
    releaseSceneLights(scene);
  });

  it('recomputes the drawn splits when a live camera turns and changes projection', () => {
    const { scene, box, behind, fit } = counted();
    const view = perspective();
    const first = fit(view, 2);
    view.rotateY(Math.PI);
    const turned = fit(view, 2);
    expect(turned).toBe(first);
    expect(draws(turned, box)).toBe(0);
    expect(draws(turned, behind)).toBe(4);
    const ortho = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.05, 4000);
    ortho.position.z = 6;
    const straight = fit(ortho, 2);
    expect(draws(straight, box)).toBe(1);
    expect(draws(straight, behind)).toBe(0);
    expect(draws(fit(perspective(), 0), box)).toBe(1);
    releaseSceneLights(scene);
  });
});

describe('the casters a directional light draws', () => {
  it.each([
    { mode: 0, casterMask: undefined, cullMask: 3, drawn: [true, true, false] },
    { mode: 0, casterMask: 2, cullMask: 3, drawn: [false, true, false] },
    { mode: 2, casterMask: 2, cullMask: 3, drawn: [false, true, false] },
    { mode: 2, casterMask: 6, cullMask: 5, drawn: [false, false, true] },
    { mode: 1, casterMask: 0, cullMask: 0xffffffff, drawn: [false, false, false] },
    { mode: 1, casterMask: 0xffffffff, cullMask: 0xffffffff, drawn: [true, true, true] },
  ])('share a layer with both shadow_caster_mask and the camera mask, case %#', (masks) => {
    installMaskHost(onTestFinished);
    const { scene, sun, box, fit } = counted();
    const shadow = fit(withMask(perspective(), masks.cullMask), masks.mode, 0, true, masks.casterMask);
    const drawn = [1, 2, 4].map((layers) => {
      box.userData.layers = layers;
      shadow.updateMatrices(sun);
      return draws(shadow, box) > 0;
    });
    expect(drawn).toEqual(masks.drawn);
    const cameraMask = shadowCameraMask(shadow.getCamera(shadow.splitCount - 1));
    expect([1, 2, 4].map((layers) => (cameraMask & layers) !== 0)).toEqual(masks.drawn);
    releaseSceneLights(scene);
  });
});
