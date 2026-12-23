/**
 * The preview sun yields to the scene's own DirectionalLight3D, never to its WorldEnvironment. Scenes
 * go through the real parser and the whole `<TscnSceneContents>` tree mounts, since the question is
 * how many lights the scene ends up with.
 */
import { withProject } from '../testing/ProjectFixture';
import { PreviewSun } from './PreviewSun';
import { waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import * as THREE from 'three';
import { TscnSceneContents } from '../SceneContents';
import { readDirectionalShadowDeclaration } from '../../shaders/shadows/directional/declaration';
import { directionalShadowBias } from '../../shaders/shadows/shadowBias';
import { ViewShowProvider } from '../viewShow/ViewShowContext';
import { TscnSceneProvider } from '../TscnSceneProvider';
import { openScene } from '../../scene/openScene';
import { settleLoads } from '../testing/settleLoads';
import { skyLightEnergy } from '../sky/skyLight';
import { PREVIEW_SUN_ENERGY, previewSunRotation } from './godotPreviewLighting';
import { fireSceneRender, fireSceneRenderEnd } from '../testing/fireSceneRender';

import '../nodes/index';

interface RenderOptions {
  sun?: boolean;
  environment?: boolean;
}

async function render(sceneText: string, { sun = true, environment = true }: RenderOptions = {}) {
  const opened = openScene({ source: sceneText, provider: { loadResource: async () => null } });
  const renderer = await ReactThreeTestRenderer.create(
    <TscnSceneProvider scene={opened}>
      <ViewShowProvider show={{ previewSun: sun, previewEnvironment: environment }}>
        <TscnSceneContents />
      </ViewShowProvider>
    </TscnSceneProvider>
  );
  // The preview yield lands with the scene's `find_children` answer.
  await settleLoads();
  return renderer;
}

const scene = (body: string) => `[gd_scene format=3]\n\n[node name="Root" type="Node3D"]\n${body}`;

const MESH = `
[node name="Cube" type="MeshInstance3D" parent="."]
`;

const DIRECTIONAL = `
[node name="Sun" type="DirectionalLight3D" parent="."]
`;

const OMNI = `
[node name="Lamp" type="OmniLight3D" parent="."]
`;

const directionalCount = (renderer: Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>) =>
  renderer.scene.findAllByType('DirectionalLight').length;

describe('preview sun yielding', () => {
  it('lights a scene that brought no light of its own', async () => {
    expect(directionalCount(await render(scene(MESH)))).toBe(1);
  });

  it('steps aside for the scene’s own DirectionalLight3D', async () => {
    // One light, not two: the scene's.
    expect(directionalCount(await render(scene(DIRECTIONAL)))).toBe(1);
  });

  it('stays for a scene lit only by an OmniLight3D', async () => {
    // Godot's counter is cast_to<DirectionalLight3D>; an omni does not match,
    // and a scene lit only by a lamp keeps the preview sun.
    expect(directionalCount(await render(scene(OMNI)))).toBe(1);
  });

  it('yields once, however many directional lights the scene has', async () => {
    const renderer = await render(
      scene(`${DIRECTIONAL}\n[node name="Fill" type="DirectionalLight3D" parent="."]\n`)
    );
    expect(directionalCount(renderer)).toBe(2);
  });

  it('yields to a DirectionalLight3D that is hidden — the counter never reads `visible`', async () => {
    const renderer = await render(
      scene(`
[node name="Sun" type="DirectionalLight3D" parent="."]
visible = false
`)
    );
    expect(directionalCount(renderer)).toBe(1);
  });

  it('goes away when the user turns the preview sun off', async () => {
    expect(directionalCount(await render(scene(MESH), { sun: false }))).toBe(0);
  });
});

describe('preview sun beside a WorldEnvironment', () => {
  const WORLD_ENV = `
[node name="WorldEnvironment" type="WorldEnvironment" parent="."]
`;

  it('leaves the preview sun alone when the scene brings a WorldEnvironment', async () => {
    // The two previews are independent counters: an environment takes away the
    // sky, never the sun. A single combined rule would leave this scene dark.
    expect(directionalCount(await render(scene(WORLD_ENV)))).toBe(1);
  });

  it('still lights a scene carrying both, with exactly the scene’s own sun', async () => {
    expect(directionalCount(await render(scene(`${DIRECTIONAL}${WORLD_ENV}`)))).toBe(1);
  });
});

describe('preview sun shadow', () => {
  const previewSunDeclaration = async () => {
    const renderer = await render(scene(MESH), { environment: false });
    const sun = renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
    return readDirectionalShadowDeclaration(sun);
  };

  it('draws the editor’s four splits', async () => {
    // `node_3d_editor_plugin.cpp:10383`.
    expect((await previewSunDeclaration())?.splitCount).toBe(4);
  });

  it('keeps the class defaults for the split offsets and blending', async () => {
    expect(await previewSunDeclaration()).toMatchObject({
      splitOffsets: [0.1, 0.2, 0.5],
      blendSplits: false,
    });
  });

  it('keeps the class default fade start', async () => {
    // The editor never sets `PARAM_SHADOW_FADE_START` on its sun (`node_3d_editor_plugin.cpp:9475-9477`).
    expect((await previewSunDeclaration())?.fadeStart).toBe(0.8);
  });

  it('keeps the class default depth bias an authored sun gets', async () => {
    // The editor never sets `PARAM_SHADOW_BIAS` or `PARAM_SHADOW_BLUR` on its sun.
    expect((await previewSunDeclaration())?.depthBias).toBe(directionalShadowBias(0.1, 2));
  });
});

describe('preview sun under an exposure', () => {
  const EXPOSED_WORLD = `
[sub_resource type="CameraAttributesPractical" id="CameraAttributesPractical_1"]
exposure_multiplier = 2.0

[node name="WorldEnvironment" type="WorldEnvironment" parent="."]
camera_attributes = SubResource("CameraAttributesPractical_1")
`;

  /** The sun's intensity in a render of the scene of `sceneText`. */
  const drawnSunIntensity = async (sceneText: string) => {
    const renderer = await render(sceneText);
    const scene = renderer.scene.instance as THREE.Scene;
    const sun = renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
    const camera = new THREE.PerspectiveCamera();
    fireSceneRender(scene, camera);
    const drawn = sun.intensity;
    fireSceneRenderEnd(scene, camera);
    return drawn;
  };

  it('draws at the exposure of the world, as every light in the render does', async () => {
    const plain = await drawnSunIntensity(scene(MESH));
    expect(await drawnSunIntensity(scene(`${MESH}${EXPOSED_WORLD}`))).toBeCloseTo(plain * 2, 10);
  });

  it('declares its own energy to the sky, which scales every disc by the exposure itself', async () => {
    const renderer = await render(scene(`${MESH}${EXPOSED_WORLD}`));
    const sun = renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
    expect(skyLightEnergy(sun)).toBe(PREVIEW_SUN_ENERGY);
  });
});

describe('preview sun pose', () => {
  it('turns as Godot’s preview sun does, so its shadow filters on the same grid', async () => {
    const renderer = await render(scene(MESH));
    const sun = renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
    sun.updateMatrixWorld();
    const sunY = new THREE.Vector3().setFromMatrixColumn(sun.matrixWorld, 1);
    const godotY = new THREE.Vector3(0, 1, 0).applyEuler(previewSunRotation());
    expect(sunY.distanceTo(godotY)).toBeLessThan(1e-9);
  });
});

it("filters over the radius of the project's directional quality, Soft Ultra's 4", async () => {
  const Project = withProject(
    '[rendering]\nlights_and_shadows/directional_shadow/soft_shadow_filter_quality=5\n'
  );
  const renderer = await ReactThreeTestRenderer.create(
    <Project>
      <PreviewSun />
    </Project>
  );
  const sun = () => renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
  await waitFor(() => expect(readDirectionalShadowDeclaration(sun())?.filterRadius).toBe(4));
  await renderer.unmount();
});

it('uses the physical default sun in a project with units enabled', async () => {
  const Project = withProject('[rendering]\nlights_and_shadows/use_physical_light_units=true\n');
  const renderer = await ReactThreeTestRenderer.create(
    <Project>
      <PreviewSun />
    </Project>
  );
  const sun = renderer.scene.findByType('DirectionalLight').instance as THREE.DirectionalLight;
  expect(sun.intensity).toBe(100000);
  expect(skyLightEnergy(sun)).toBe(100000);
  expect(sun.color.g).toBeLessThan(1);
  await renderer.unmount();
});
