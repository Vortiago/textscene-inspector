import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { SpotLight3D } from './Component';
import { computeWorldBoundingBox } from '../../../../r3f/bounds';
import type { TscnNode } from '../../../../parser/types';
import type { SpotLight3DProperties } from './types';
import { LIGHT_INTENSITY_SCALE } from '../../../../r3f/lightConstants';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import { SceneShadowFitter } from '../../../../r3f/SceneShadowFitter';
import { withProject } from '../../../../r3f/testing/ProjectFixture';
import { positionalShadowOf } from '../../../../shaders/shadows/positional/positionalShadowRow';
import { waitFor } from '@testing-library/react';

function makeNode(overrides: Partial<SpotLight3DProperties> = {}): TscnNode {
  const props: SpotLight3DProperties = {
    name: 'Torch',
    editor_only: false,
    layers: 1,
    light_cull_mask: 0xffffffff,
    light_color: 'Color(1, 1, 1, 1)',
    light_energy: 1,
    light_bake_mode: 2,
    shadow_enabled: false,
    spot_range: 10,
    spot_angle: 30,
    spot_attenuation: 1.0,
    spot_angle_attenuation: 1.0,
    ...overrides,
  };
  return {
    rawProperties: {},
    name: props.name ?? 'Torch',
    type: 'SpotLight3D',
    children: [],
    properties: props,
  };
}

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** Plays `WebGLRenderer.render`'s part: the scene's `onBeforeRender` runs with the camera first. */
function renderThrough(renderer: Renderer): void {
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  const scene = renderer.scene.instance as THREE.Scene;
  scene.updateMatrixWorld();
  const beforeRender = scene.onBeforeRender as (...args: unknown[]) => void;
  beforeRender.call(scene, null, scene, camera, null);
}

describe('<SpotLight3D>', () => {
  it('keeps shadow_bias in Godot’s clip depth, for the patched spot lookup', async () => {
    // 0.03 / 100 * soft_shadow_scale(2) (`light_storage.cpp:971`, `:1024`).
    const renderer = await ReactThreeTestRenderer.create(
      <SpotLight3D node={makeNode({ shadow_enabled: true, spot_range: 5 })} />
    );
    const light = renderer.scene.findByType('SpotLight');
    expect(instanceAs<THREE.SpotLight>(light).shadow.bias).toBeCloseTo(0.0006, 12);
  });

  it("scales shadow_bias by the project's positional quality, Hard's radius of 1", async () => {
    const Project = withProject(
      '[rendering]\n\nlights_and_shadows/positional_shadow/soft_shadow_filter_quality=0\n'
    );
    const renderer = await ReactThreeTestRenderer.create(
      <Project>
        <SpotLight3D node={makeNode({ shadow_enabled: true, spot_range: 5 })} />
      </Project>
    );
    const light = () => instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight'));
    await waitFor(() => expect(light().shadow.bias).toBeCloseTo(0.0003, 12));
  });

  it('renders the map from Godot’s 0.025 near plane, which the bias needs', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SpotLight3D node={makeNode({ shadow_enabled: true, spot_range: 5 })} />
    );
    expect(instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight')).shadow.camera.near).toBe(
      0.025
    );
  });

  it('renders a SpotLight', async () => {
    const renderer = await ReactThreeTestRenderer.create(<SpotLight3D node={makeNode()} />);
    expect(renderer.scene.findAllByType('SpotLight').length).toBe(1);
  });

  it('converts spot_angle from degrees to radians', async () => {
    const renderer = await ReactThreeTestRenderer.create(<SpotLight3D node={makeNode({ spot_angle: 90 })} />);
    const light = renderer.scene.findByType('SpotLight');
    expect(instanceAs<THREE.SpotLight>(light).angle).toBeCloseTo(Math.PI / 2, 5);
  });

  it('converts spot_angle as Godot rounds it, p_y * (PI / 180)', async () => {
    // 0.05235987755982988 is what (3 * PI) / 180 gives; Godot's expression gives ...89.
    const renderer = await ReactThreeTestRenderer.create(<SpotLight3D node={makeNode({ spot_angle: 3 })} />);
    const light = renderer.scene.findByType('SpotLight');
    expect(instanceAs<THREE.SpotLight>(light).angle).toBe(0.05235987755982989);
  });

  it('maps spot_range to distance', async () => {
    const renderer = await ReactThreeTestRenderer.create(<SpotLight3D node={makeNode({ spot_range: 25 })} />);
    const light = renderer.scene.findByType('SpotLight');
    expect(instanceAs<THREE.SpotLight>(light).distance).toBe(25);
  });

  it('cuts a zero spot_range off at the light buffer’s 0.001, not at no distance', async () => {
    // three reads a distance of 0 as no cutoff. Godot floors the range (`light_storage.cpp:895`).
    const renderer = await ReactThreeTestRenderer.create(
      <SpotLight3D node={makeNode({ shadow_enabled: true, spot_range: 0 })} />
    );
    const light = instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight'));
    expect(light.distance).toBe(0.001);
    expect(light.shadow.camera.far).toBe(0.001);
  });

  it("carries Godot's cone exponent in the penumbra's cosine", async () => {
    const renderer = await ReactThreeTestRenderer.create(<SpotLight3D node={makeNode({ spot_angle: 50 })} />);
    const light = instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight'));
    expect(Math.cos(light.angle * (1 - light.penumbra))).toBeCloseTo(-Math.SQRT1_2, 10);
  });

  it('applies energy * LIGHT_INTENSITY_SCALE as intensity', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SpotLight3D node={makeNode({ light_energy: 2 })} />
    );
    const light = renderer.scene.findByType('SpotLight');
    expect(instanceAs<THREE.SpotLight>(light).intensity).toBe(2 * LIGHT_INTENSITY_SCALE);
  });
});

/** The light with the scene's fitter, as `<TscnSceneContents>` mounts both. */
function withFitter(node: TscnNode) {
  return (
    <>
      <SpotLight3D node={node} />
      <SceneShadowFitter />
    </>
  );
}

describe('<SpotLight3D> shadow fit', () => {
  it("fits Godot's slot and the normal bias, and gives the row Soft Low's radius, before each render", async () => {
    const renderer = await ReactThreeTestRenderer.create(withFitter(makeNode({ shadow_enabled: true })));
    renderThrough(renderer);
    const light = instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight'));
    expect(light.shadow.mapSize.x).toBe(1024);
    expect(positionalShadowOf(light)?.qualityRadius).toBe(2);
    expect(light.shadow.normalBias).toBeCloseTo(10 / 1024, 12);
  });

  it('carries shadow_blur to the row, and widens the offset with shadow_normal_bias', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      withFitter(makeNode({ shadow_enabled: true, shadow_blur: 3, shadow_normal_bias: 0.5 }))
    );
    renderThrough(renderer);
    const light = instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight'));
    expect(positionalShadowOf(light)?.blur).toBe(3);
    expect(light.shadow.normalBias).toBeCloseTo(5 / 1024, 12);
  });

  it('gives a light without a shadow no row (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(withFitter(makeNode({ shadow_blur: 3 })));
    renderThrough(renderer);
    expect(
      positionalShadowOf(instanceAs<THREE.SpotLight>(renderer.scene.findByType('SpotLight')))
    ).toBeUndefined();
  });
});

describe('<SpotLight3D> selection box', () => {
  // `Light3D::get_aabb` is the box of the cone along -Z (`light_3d.cpp:164-176`).
  it('is the box of the cone, with sin(angle) * range for half its width', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SpotLight3D node={makeNode({ spot_range: 10, spot_angle: 30 })} />
    );
    const box = computeWorldBoundingBox(renderer.scene.instance as THREE.Object3D);
    expect(box.min.x).toBeCloseTo(-5, 5);
    expect(box.max.y).toBeCloseTo(5, 5);
    expect([box.min.z, box.max.z]).toEqual([-10, 0]);
  });

  it('is the cube round the range for an angle past 90 degrees', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <SpotLight3D node={makeNode({ spot_range: 4, spot_angle: 100 })} />
    );
    const box = computeWorldBoundingBox(renderer.scene.instance as THREE.Object3D);
    expect(box.min.toArray()).toEqual([-4, -4, -4]);
    expect(box.max.toArray()).toEqual([4, 4, 4]);
  });
});
