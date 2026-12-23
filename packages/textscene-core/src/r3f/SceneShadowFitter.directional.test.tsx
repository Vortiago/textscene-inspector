/**
 * The fitter's directional fit as the hosts mount it: inside `<TscnSceneContents>`, fitting the
 * preview sun and an authored sun before each render. The test renderer draws nothing, so
 * `renderThrough` plays the part of `WebGLRenderer.render`.
 */
import { describe, expect, it, onTestFinished } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SceneShadowFitter, useSceneShadowFit } from './SceneShadowFitter';
import { directionalShadowUserData } from '../shaders/shadows/directional/declaration';
import { splitSunOf } from '../shaders/shadows/directional/splitSun';
import { positionalShadowUserData } from '../shaders/shadows/positional/declaration';
import { sceneSuns } from './surfaceLight/surfaceLight';
import { TscnSceneContents } from './SceneContents';
import { ViewShowProvider } from './viewShow/ViewShowContext';
import { TscnSceneProvider } from './TscnSceneProvider';
import { openScene } from '../scene/openScene';
import { settleLoads } from './testing/settleLoads';
import { degToRad } from '../godot/math/math.js';
import { ROOT_POSITIONAL_SHADOW_ATLAS } from '../godot/scene/viewport';
import { withProject } from './testing/ProjectFixture';
import { RunningGameScope } from './contexts/EditorHintContext';
import { waitFor } from '@testing-library/react';
import {
  directionalShadowAtlasSide,
  sizeDirectionalShadowAtlas,
} from '../shaders/shadows/directional/shadowAtlas';

import './nodes/index';

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

const UNFITTED_LEFT = new THREE.DirectionalLight().shadow.camera.left;

async function renderScene(sceneText: string): Promise<Renderer> {
  const scene = openScene({ source: sceneText, provider: { loadResource: async () => null } });
  const renderer = await ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={scene}>
      <ViewShowProvider show={{ previewSun: true, previewEnvironment: false }}>
        <TscnSceneContents />
      </ViewShowProvider>
    </TscnSceneProvider>
  );
  // The preview sun mounts with the scene's `find_children` answer.
  await settleLoads();
  return renderer;
}

function onlyDirectionalLight(renderer: Renderer): THREE.DirectionalLight {
  return renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
}

/** What `WebGLRenderer.render` does before its shadow pass: matrices, then the scene hook. */
function renderThrough(renderer: Renderer, camera: THREE.Camera): void {
  const scene = renderer.scene.instance as THREE.Scene;
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  const beforeRender = scene.onBeforeRender as (...args: unknown[]) => void;
  beforeRender.call(scene, null, scene, camera, null);
}

function cameraAt(x: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 4000);
  camera.position.set(x, 10, 40);
  camera.lookAt(x, 0, 0);
  return camera;
}

const scene = (body: string) => `[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n${body}`;

/** The width of split `split`'s box, or null for a light that drew no splits. */
function splitWidth(light: THREE.DirectionalLight, split: number): number | null {
  const camera = splitSunOf(light)?.shadow.getCamera(split);
  return camera ? camera.right - camera.left : null;
}

/** The left edge of the first split's box, or null for a light that drew no splits. */
function firstSplitLeft(light: THREE.DirectionalLight): number | null {
  return splitSunOf(light)?.shadow.getCamera(0).left ?? null;
}

describe('<SceneShadowFitter> directional fit in the scene contents', () => {
  it.each(['', '\n[node name="Sun" type="DirectionalLight3D" parent="."]\nshadow_enabled = true\n'])(
    'keeps lighting and drops every shadow draw until the view restores it (%s)',
    async (sun) => {
      const source = scene(`${sun}
[node name="Spot" type="SpotLight3D" parent="."]
shadow_enabled = true
spot_range = 100.0
[node name="Omni" type="OmniLight3D" parent="."]
shadow_enabled = true
omni_range = 100.0
[node name="Area" type="AreaLight3D" parent="."]
shadow_enabled = true
[node name="Unshadowed" type="SpotLight3D" parent="."]
`);
      const model = openScene({ source, provider: { loadResource: async () => null } });
      const view = (shadows: boolean) => (
        <TscnSceneProvider scene={model}>
          <ViewShowProvider show={{ previewSun: true, previewEnvironment: false }} quality={{ shadows }}>
            <TscnSceneContents />
          </ViewShowProvider>
        </TscnSceneProvider>
      );
      const renderer = await ReactThreeTestRenderer.create(view(true));
      await settleLoads();
      const directional = onlyDirectionalLight(renderer);
      const [spot, unshadowed] = renderer.scene.findAllByType('SpotLight').map((node) => node.instance);
      const omni = renderer.scene.findByType('PointLight').instance;
      const area = renderer.scene.findByType('RectAreaLight').instance;
      const casters = [directional, spot!, omni, area];
      renderThrough(renderer, cameraAt(0));
      expect(splitSunOf(directional)).not.toBeNull();
      await renderer.update(view(false));
      renderThrough(renderer, cameraAt(0));
      expect(splitSunOf(directional)).toBeNull();
      expect(casters.every((light) => !light.castShadow)).toBe(true);
      const suns = sceneSuns(renderer.scene.instance as THREE.Scene);
      expect(suns).toHaveLength(1);
      expect(suns[0]!.shadow).toBeUndefined();
      await renderer.update(view(true));
      renderThrough(renderer, cameraAt(0));
      expect(splitSunOf(directional)).not.toBeNull();
      expect(casters.every((light) => light.castShadow)).toBe(true);
      expect(unshadowed!.castShadow).toBe(false);
      await renderer.unmount();
    }
  );

  it('fits the preview sun in four splits before a render', async () => {
    const renderer = await renderScene(scene('\n[node name="Cube" type="MeshInstance3D" parent="."]\n'));
    renderThrough(renderer, cameraAt(0));
    const light = onlyDirectionalLight(renderer);
    expect(splitSunOf(light)?.shadow.splitCount).toBe(4);
    expect(splitWidth(light, 0)).toBeLessThan(splitWidth(light, 3)!);
  });

  it('fits an authored orthogonal sun wherever its node stands', async () => {
    const renderer = await renderScene(
      scene(`
[node name="Sun" type="DirectionalLight3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 0.5, 0.866025, 0, -0.866025, 0.5, 500, 40, -900)
shadow_enabled = true
directional_shadow_mode = 0
directional_shadow_max_distance = 80.0
`)
    );
    renderThrough(renderer, cameraAt(0));
    const light = onlyDirectionalLight(renderer);
    expect(splitSunOf(light)?.shadow.splitCount).toBe(1);
    // The box spans the camera's view, not a fixed patch round the node.
    expect(splitWidth(light, 0)).toBeGreaterThan(80);
  });

  it('fits an authored sun in Godot’s default four splits', async () => {
    const renderer = await renderScene(
      scene(`
[node name="Sun" type="DirectionalLight3D" parent="."]
transform = Transform3D(1, 0, 0, 0, 0.5, 0.866025, 0, -0.866025, 0.5, 500, 40, -900)
shadow_enabled = true
directional_shadow_max_distance = 80.0
`)
    );
    renderThrough(renderer, cameraAt(0));
    const light = onlyDirectionalLight(renderer);
    // The last split reaches from 40 to 80, so its box spans more than 40 units of view.
    expect(splitWidth(light, 3)).toBeGreaterThan(40);
    expect(splitWidth(light, 0)! * 2).toBeLessThan(splitWidth(light, 3)!);
  });

  it('sets the soft shadow of an authored sun with an angular distance before a render', async () => {
    const renderer = await renderScene(
      scene(`
[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true
light_angular_distance = 5.0
`)
    );
    renderThrough(renderer, cameraAt(0));
    const shadow = splitSunOf(onlyDirectionalLight(renderer))!.shadow;
    expect(shadow.softShadowAngle).toBeCloseTo(Math.tan(degToRad(5)), 6);
    expect(shadow.godotRangeBegins.toArray().some((rangeBegin) => rangeBegin !== 0)).toBe(true);
  });

  it('sets no soft shadow angle for a sun whose blur is zero, as Godot takes the PCF (edge case)', async () => {
    const renderer = await renderScene(
      scene(`
[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true
shadow_blur = 0.0
light_angular_distance = 5.0
`)
    );
    renderThrough(renderer, cameraAt(0));
    expect(splitSunOf(onlyDirectionalLight(renderer))!.shadow.softShadowAngle).toBe(0);
  });

  it("publishes a shadowed sun with its shadow, in the split sun's matrices and slots", async () => {
    const renderer = await renderScene(
      scene(`
[node name="Sun" type="DirectionalLight3D" parent="."]
shadow_enabled = true
shadow_opacity = 0.6
directional_shadow_mode = 1
directional_shadow_blend_splits = true
`)
    );
    renderThrough(renderer, cameraAt(0));
    const [sun] = sceneSuns(renderer.scene.instance as THREE.Scene);
    const split = splitSunOf(onlyDirectionalLight(renderer))!.shadow;
    const { opacity, blendSplits, splitEnds, normalBiases } = sun!.shadow!;
    expect({ opacity, blendSplits }).toEqual({ opacity: 0.6, blendSplits: true });
    expect(Array.from(splitEnds)).toEqual(split._cascadeData.map((slot) => slot.x));
    expect(Array.from(normalBiases)).toEqual(split._cascadeData.map((slot) => slot.z));
    expect(sun!.shadow!.splitMatrix(1)).toBe(split.getMatrix(1));
  });

  it('publishes a sun without shadows with no shadow (edge case)', async () => {
    const renderer = await renderScene(scene('\n[node name="Sun" type="DirectionalLight3D" parent="."]\n'));
    renderThrough(renderer, cameraAt(0));
    expect(sceneSuns(renderer.scene.instance as THREE.Scene)[0]!.shadow).toBeUndefined();
  });

  it('leaves a sun without shadows alone (edge case)', async () => {
    const renderer = await renderScene(scene('\n[node name="Sun" type="DirectionalLight3D" parent="."]\n'));
    renderThrough(renderer, cameraAt(0));
    const light = onlyDirectionalLight(renderer);
    expect(light.shadow.camera.left).toBe(UNFITTED_LEFT);
    expect(splitSunOf(light)).toBeNull();
  });
});

/** A casting light that declares its shadow, in `splitCount` splits. */
function declaredLight(splitCount: number): THREE.DirectionalLight {
  const light = new THREE.DirectionalLight();
  light.castShadow = true;
  light.userData = directionalShadowUserData({
    maxDistance: 50,
    pancakeSize: 20,
    flattensNearCasters: true,
    fadeStart: 0.8,
    depthBias: 0,
    casterBias: 0,
    normalBias: 2,
    transmittanceBias: 0,
    filterRadius: 2,
    softShadowAngle: 0,
    drawsSoftShadow: false,
    splitCount,
    splitOffsets: [0.1, 0.2, 0.5],
    blendSplits: false,
    sharesAtlas: true,
  });
  return light;
}

describe('<SceneShadowFitter> directional fit on its own', () => {
  async function mountWithLight(
    splitCount = 1
  ): Promise<{ renderer: Renderer; light: THREE.DirectionalLight }> {
    const light = declaredLight(splitCount);
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <primitive object={light} />
        <SceneShadowFitter />
      </>
    );
    return { renderer, light };
  }

  it('fits a declared light it finds in the scene', async () => {
    const { renderer, light } = await mountWithLight();
    renderThrough(renderer, cameraAt(0));
    expect(firstSplitLeft(light)).not.toBeNull();
  });

  it('fits each render to its own camera, in any order', async () => {
    const { renderer, light } = await mountWithLight();
    renderThrough(renderer, cameraAt(0));
    const mainLeft = firstSplitLeft(light)!;
    renderThrough(renderer, cameraAt(500));
    expect(firstSplitLeft(light)).not.toBeCloseTo(mainLeft, 3);
    renderThrough(renderer, cameraAt(0));
    expect(firstSplitLeft(light)).toBeCloseTo(mainLeft, 9);
  });

  it('stops fitting once unmounted (edge case)', async () => {
    const { renderer, light } = await mountWithLight();
    const scene = renderer.scene.instance as THREE.Scene;
    await renderer.unmount();
    scene.add(light);
    renderThrough(renderer, cameraAt(0));
    expect(splitSunOf(light)).toBeNull();
  });

  it('hands a split light its own shading back once unmounted (edge case)', async () => {
    const { renderer, light } = await mountWithLight(4);
    renderThrough(renderer, cameraAt(0));
    expect(splitSunOf(light)).not.toBeNull();
    await renderer.unmount();
    expect(splitSunOf(light)).toBeNull();
    expect(light.layers.isEnabled(0)).toBe(true);
  });

  it('hands a split light its own shading back when the fitter unmounts and the light stays (edge case)', async () => {
    const { renderer, light } = await mountWithLight(4);
    renderThrough(renderer, cameraAt(0));
    await renderer.update(<primitive object={light} />);
    expect(light.parent).not.toBeNull();
    expect(splitSunOf(light)).toBeNull();
    expect(light.layers.isEnabled(0)).toBe(true);
  });

  it('hands a light past the eighth its layers back once unmounted (edge case)', async () => {
    const lights = Array.from({ length: 9 }, () => declaredLight(4));
    const renderer = await ReactThreeTestRenderer.create(
      <>
        {lights.map((light) => (
          <primitive key={light.uuid} object={light} />
        ))}
        <SceneShadowFitter />
      </>
    );
    renderThrough(renderer, cameraAt(0));
    expect(lights[8]!.layers.isEnabled(0)).toBe(false);
    await renderer.unmount();
    expect(lights[8]!.layers.isEnabled(0)).toBe(true);
  });

  it('leaves the shadow unfitted for a render through a camera without a depth range (error case)', async () => {
    const { renderer, light } = await mountWithLight();
    renderThrough(renderer, new THREE.Camera());
    expect(splitSunOf(light)).toBeNull();
  });

  it("sizes the directional atlas to the project's directional_shadow/size", async () => {
    onTestFinished(() => sizeDirectionalShadowAtlas(4096));
    const Project = withProject('[rendering]\n\nlights_and_shadows/directional_shadow/size=1024\n');
    await ReactThreeTestRenderer.create(
      <Project>
        <SceneShadowFitter />
      </Project>
    );
    await waitFor(() => expect(directionalShadowAtlasSide()).toBe(1024));
  });

  it("keeps Godot's 4096 outside a project (edge case)", async () => {
    onTestFinished(() => sizeDirectionalShadowAtlas(4096));
    sizeDirectionalShadowAtlas(512);
    await ReactThreeTestRenderer.create(<SceneShadowFitter />);
    expect(directionalShadowAtlasSide()).toBe(4096);
  });

  it('renders nothing into the scene', async () => {
    const renderer = await ReactThreeTestRenderer.create(<SceneShadowFitter />);
    expect(renderer.scene.children).toHaveLength(0);
  });
});

describe('useSceneShadowFit', () => {
  function FitScene({ scene }: { scene: THREE.Scene | null }) {
    useSceneShadowFit(scene, ROOT_POSITIONAL_SHADOW_ATLAS);
    return null;
  }

  it('fits the scene it is given, not the canvas scene', async () => {
    const own = new THREE.Scene();
    const light = declaredLight(1);
    own.add(light);
    await ReactThreeTestRenderer.create(<FitScene scene={own} />);
    own.updateMatrixWorld();
    (own.onBeforeRender as (...args: unknown[]) => void).call(own, null, own, cameraAt(0), null);
    expect(splitSunOf(light)).not.toBeNull();
  });

  it('fits a directional and a spot light in the same render', async () => {
    const own = new THREE.Scene();
    const sun = declaredLight(1);
    const spot = new THREE.SpotLight(0xffffff, 1, 8, Math.PI / 4);
    spot.castShadow = true;
    spot.userData = positionalShadowUserData({ normalBias: 1, qualityRadius: 2 });
    spot.shadow.mapSize.set(64, 64);
    own.add(sun, spot, spot.target);
    await ReactThreeTestRenderer.create(<FitScene scene={own} />);
    own.updateMatrixWorld();
    (own.onBeforeRender as (...args: unknown[]) => void).call(own, null, own, cameraAt(0), null);
    expect(splitSunOf(sun)).not.toBeNull();
    expect(spot.shadow.mapSize.x).not.toBe(64);
  });

  const sizedTo3000 = withProject('[rendering]\n\nlights_and_shadows/directional_shadow/size=3000\n');

  it("sizes the directional atlas to a running game's directional_shadow/size as written (light_storage.cpp:49)", async () => {
    onTestFinished(() => sizeDirectionalShadowAtlas(4096));
    const Project = sizedTo3000;
    await ReactThreeTestRenderer.create(
      <Project>
        <RunningGameScope>
          <FitScene scene={new THREE.Scene()} />
        </RunningGameScope>
      </Project>
    );
    await waitFor(() => expect(directionalShadowAtlasSide()).toBe(3000));
  });

  it('rounds the size up to a power of two in the editor (editor_node.cpp:490, light_storage.cpp:2556)', async () => {
    onTestFinished(() => sizeDirectionalShadowAtlas(512));
    sizeDirectionalShadowAtlas(512);
    const Project = sizedTo3000;
    await ReactThreeTestRenderer.create(
      <Project>
        <FitScene scene={new THREE.Scene()} />
      </Project>
    );
    await waitFor(() => expect(directionalShadowAtlasSide()).toBe(4096));
  });

  it('fits nothing for a null scene (edge case)', async () => {
    const light = declaredLight(1);
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <primitive object={light} />
        <FitScene scene={null} />
      </>
    );
    renderThrough(renderer, cameraAt(0));
    expect(splitSunOf(light)).toBeNull();
  });
});
