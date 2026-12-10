import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { visualLayersOf } from '../../../../r3f/visualLayers';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { AreaLight3D } from './Component';
import type { TscnNode } from '../../../../parser/types';
import type { AreaLight3DProperties } from './types';
import { LIGHT_INTENSITY_SCALE } from '../../../../r3f/lightConstants';
import { instanceAs } from '../../testing/reactThreeTestInstance';
import * as THREE from 'three';
import { areaLightUserData } from '../../../../r3f/areaLight/areaLightFalloff';
import { fireSceneRenderFrom } from '../../../../r3f/testing/fireSceneRender';
import { readFogLightDeclaration } from '../../../../r3f/fog/fogLightDeclaration';
import {
  AtlasAreaShadow,
  type AreaShadowLight,
} from '../../../../shaders/shadows/positional/atlasAreaShadow';
import { readPositionalShadowDeclaration } from '../../../../shaders/shadows/positional/declaration';
import { SceneStack } from '../../../../r3f/testing/SceneStack';
import { createFakeResourceLoader } from '../../../../resources/testing/createFakeResourceLoader';
import type { TscnInternalResource } from '../../../../parser/types';
import { areaTexturePlacement, updateAreaLightAtlas } from '../../../../r3f/areaLight/areaLightAtlas';
import {
  AREA_LIGHT_STATICS,
  installLightBakeModeUniforms,
  writeLightBakeModeUniforms,
} from '../../../../r3f/lightBakeMode/lightBakeMode';
import { sceneLights } from '../../../../shaders/shadows/directional/lightLists';
import { slottedLights } from '../../../../r3f/lightSlots';
import { litUniformArray } from '../../../../r3f/testing/litUniformArray';
import { BakeMode, LIGHT_3D_DEFAULTS } from '../../../../godot/scene/light';
import { ltcTables } from '../../../../godot/rendering/lights/ltc';
import { installGodotAreaLight } from '../../../../r3f/areaLight/areaLightChunk';
import { snapshotShaderGlobals } from '../../../../r3f/testing/shaderPatches';
import { untilAreaLightShows } from '../../../../r3f/testing/untilAreaLightShows';

/** Where the atlas places a light that shows no texture. */
function untexturedPlacement() {
  return areaTexturePlacement(new THREE.RectAreaLight());
}

function makeNode(overrides: Partial<AreaLight3DProperties> = {}): TscnNode {
  const props: AreaLight3DProperties = {
    name: 'Area',
    editor_only: false,
    layers: 1,
    light_cull_mask: 0xffffffff,
    light_color: 'Color(1, 1, 1, 1)',
    light_energy: 1,
    light_bake_mode: LIGHT_3D_DEFAULTS.bakeMode,
    light_specular: 1,
    light_size: 0.5,
    shadow_enabled: false,
    area_range: 5,
    area_attenuation: 1,
    area_size: { x: 1, y: 1 },
    area_normalize_energy: true,
    ...overrides,
  };
  return {
    rawProperties: {},
    name: props.name ?? 'Area',
    type: 'AreaLight3D',
    children: [],
    properties: props,
  };
}

/** A red-to-blue GradientTexture2D at Godot's default 64×64. */
const GRADIENT_RESOURCES: TscnInternalResource[] = [
  { id: 'Gradient_1', type: 'Gradient', data: { colors: 'PackedColorArray(1, 0, 0, 1, 0, 0, 1, 1)' } },
  { id: 'GradientTexture2D_1', type: 'GradientTexture2D', data: { gradient: 'SubResource("Gradient_1")' } },
];

type Renderer = Awaited<ReturnType<typeof ReactThreeTestRenderer.create>>;

/** Renderers whose lights may still hold a texture in the shared atlas, unmounted after each test. */
const gradientRenderers: Renderer[] = [];

afterEach(async () => {
  for (const renderer of gradientRenderers.splice(0)) await renderer.unmount();
  updateAreaLightAtlas(4096);
});

async function createWithGradient(node: TscnNode): Promise<Renderer> {
  const renderer = await ReactThreeTestRenderer.create(
    <SceneStack
      loader={createFakeResourceLoader().loader}
      scene={{ internalResources: GRADIENT_RESOURCES, externalResources: [] }}
    >
      <AreaLight3D node={node} />
    </SceneStack>
  );
  gradientRenderers.push(renderer);
  return renderer;
}

/** Where the light pass finds the rendered light's texture in the atlas. */
function placementOf(renderer: Renderer) {
  updateAreaLightAtlas(4096);
  return areaTexturePlacement(instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight')));
}

function areaShadowOf(renderer: Renderer): AtlasAreaShadow {
  return instanceAs<AreaShadowLight>(renderer.scene.findByType('RectAreaLight')).shadow;
}

describe('<AreaLight3D>', () => {
  it('renders a RectAreaLight', async () => {
    const renderer = await ReactThreeTestRenderer.create(<AreaLight3D node={makeNode()} />);
    expect(renderer.scene.findAllByType('RectAreaLight').length).toBe(1);
  });

  /** `<AreaLight3D>` from fresh modules, whose LTC load has not started yet. */
  async function freshAreaLight3D(): Promise<typeof AreaLight3D> {
    vi.resetModules();
    return (await import('./Component')).AreaLight3D;
  }

  it("shows its light with Godot's LTC tables in place of three's", async () => {
    onTestFinished(snapshotShaderGlobals());
    installGodotAreaLight();
    const FreshAreaLight3D = await freshAreaLight3D();
    const renderer = await ReactThreeTestRenderer.create(<FreshAreaLight3D node={makeNode()} />);
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    const { lut1, lut2 } = ltcTables();
    const uniforms = THREE.UniformsLib as unknown as Record<string, THREE.DataTexture>;

    await untilAreaLightShows(light);
    expect(uniforms.LTC_FLOAT_1!.image.data).toEqual(lut1);
    expect(uniforms.LTC_FLOAT_2!.image.data).toEqual(lut2);
    expect(uniforms.LTC_HALF_1!.image.data).toEqual(
      new Uint16Array(Array.from(lut1, THREE.DataUtils.toHalfFloat))
    );
  });

  it("keeps three's LTC tables while three's own area light shades (error case)", async () => {
    onTestFinished(snapshotShaderGlobals());
    const uniforms = THREE.UniformsLib as unknown as Record<string, THREE.DataTexture | undefined>;
    const threeTable = uniforms.LTC_FLOAT_1;
    const FreshAreaLight3D = await freshAreaLight3D();
    const renderer = await ReactThreeTestRenderer.create(<FreshAreaLight3D node={makeNode()} />);
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));

    await untilAreaLightShows(light);
    expect(uniforms.LTC_FLOAT_1).toBe(threeTable);
  });

  it('hides its light while the LTC tables load, so three binds them when it first counts the light', async () => {
    let releaseTables = () => {};
    const tablesLoaded = new Promise<void>((resolve) => (releaseTables = resolve));
    vi.doMock('../../../../r3f/areaLight/ltcTextures', async () => {
      await tablesLoaded;
      return { installLtcTextures: () => {} };
    });
    onTestFinished(() => vi.doUnmock('../../../../r3f/areaLight/ltcTextures'));
    const FreshAreaLight3D = await freshAreaLight3D();
    const renderer = await ReactThreeTestRenderer.create(<FreshAreaLight3D node={makeNode()} />);
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));

    expect(light.visible).toBe(false);
    releaseTables();
    await untilAreaLightShows(light);
  });

  it('maps area_size width to RectAreaLight width', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ area_size: { x: 4, y: 1 } })} />
    );
    const light = renderer.scene.findByType('RectAreaLight');
    expect(instanceAs<THREE.RectAreaLight>(light).width).toBe(4);
  });

  it('maps area_size height to RectAreaLight height', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ area_size: { x: 2, y: 3 } })} />
    );
    const light = renderer.scene.findByType('RectAreaLight');
    expect(instanceAs<THREE.RectAreaLight>(light).height).toBe(3);
  });

  it('applies energy * LIGHT_INTENSITY_SCALE as intensity', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ light_energy: 2.0 })} />
    );
    const light = renderer.scene.findByType('RectAreaLight');
    expect(instanceAs<THREE.RectAreaLight>(light).intensity).toBe(2.0 * LIGHT_INTENSITY_SCALE);
  });

  it('casts its shadow while shadow_enabled is on', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ shadow_enabled: true })} />
    );
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    expect(light.castShadow).toBe(true);
    expect((light as { shadow?: unknown }).shadow).toBeInstanceOf(AtlasAreaShadow);
  });

  it('casts nothing while shadow_enabled is off (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(<AreaLight3D node={makeNode()} />);
    expect(instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight')).castShadow).toBe(
      false
    );
  });

  it('gives its shadow the range, the size, the bias, the opacity and the penumbra', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D
        node={makeNode({
          shadow_enabled: true,
          area_range: 6,
          area_size: { x: 2, y: 1 },
          shadow_bias: 0.3,
          shadow_opacity: 0.6,
          light_size: 0.25,
        })}
      />
    );
    const shadow = areaShadowOf(renderer);
    expect([shadow.range, shadow.size.x, shadow.size.y, shadow.bias]).toEqual([6, 2, 1, 0.3]);
    expect(shadow.opacity).toBe(0.6);
  });

  it("takes AreaLight3D's own shadow bias, 0.1, when the scene sets none", async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ shadow_enabled: true })} />
    );
    expect(areaShadowOf(renderer).bias).toBe(0.1);
  });

  it('declares its shadow to the fitter, a penumbra of its size times the blur alone', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ shadow_enabled: true, shadow_blur: 1.5, shadow_normal_bias: 2 })} />
    );
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    expect(readPositionalShadowDeclaration(light)).toMatchObject({ normalBias: 2, softShadowRadius: -0.75 });
  });

  it('filters a light without a size at the blur times the quality radius (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ shadow_enabled: true, light_size: 0 })} />
    );
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    expect(readPositionalShadowDeclaration(light)?.softShadowRadius).toBe(2);
  });

  it('carries area_range, area_attenuation and light_specular to the shader', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ area_range: 2, area_attenuation: 0.5, light_specular: 0.25 })} />
    );
    const light = renderer.scene.findByType('RectAreaLight');
    expect(instanceAs<THREE.RectAreaLight>(light).userData).toMatchObject(
      areaLightUserData({ range: 2, attenuation: 0.5, specular: 0.25 })
    );
  });

  it('declares light_volumetric_fog_energy to the volumetric fog', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ light_volumetric_fog_energy: 2.5 })} />
    );
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    expect(readFogLightDeclaration(light)).toEqual({ energy: 2.5 });
  });

  it("declares Godot's fog energy of 1 when the scene sets none (edge case)", async () => {
    const renderer = await ReactThreeTestRenderer.create(<AreaLight3D node={makeNode()} />);
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    expect(readFogLightDeclaration(light)).toEqual({ energy: 1 });
  });

  it('fades the light and its shadow by the distance to the rendering camera', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D
        node={makeNode({
          shadow_enabled: true,
          distance_fade_enabled: true,
          distance_fade_begin: 10,
          distance_fade_shadow: 6,
          distance_fade_length: 4,
        })}
      />
    );
    fireSceneRenderFrom(renderer.scene.instance as THREE.Scene, 12);
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));
    // smoothstep(0, 1, 1 - (12 - 10) / 4) is 0.5, and the shadow is past 6 + 4.
    expect(light.intensity).toBeCloseTo(0.5 * LIGHT_INTENSITY_SCALE, 6);
    expect(areaShadowOf(renderer).opacity).toBe(0);
  });

  it('puts its area_texture in the area light atlas', async () => {
    const renderer = await createWithGradient(
      makeNode({ area_texture: 'SubResource("GradientTexture2D_1")' })
    );

    expect(placementOf(renderer)).toEqual({ rect: { x: 0, y: 0, width: 0.25, height: 0.25 }, maxMipmap: 5 });
  });

  it('takes its texture out of the atlas when it unmounts (edge case)', async () => {
    const renderer = await createWithGradient(
      makeNode({ area_texture: 'SubResource("GradientTexture2D_1")' })
    );
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));

    await renderer.unmount();
    updateAreaLightAtlas(4096);

    expect(areaTexturePlacement(light)).toEqual(untexturedPlacement());
  });

  it('lights untextured when area_texture names nothing the scene holds (error case)', async () => {
    const renderer = await createWithGradient(makeNode({ area_texture: 'SubResource("Missing")' }));

    expect(placementOf(renderer)).toEqual(untexturedPlacement());
  });

  it('subtracts light when light_negative is on', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ light_energy: 2.0, light_negative: true })} />
    );
    const light = renderer.scene.findByType('RectAreaLight');
    expect(instanceAs<THREE.RectAreaLight>(light).intensity).toBe(-2.0 * LIGHT_INTENSITY_SCALE);
  });

  it('draws nothing past the end of the fade (edge case)', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D
        node={makeNode({ distance_fade_enabled: true, distance_fade_begin: 1, distance_fade_length: 1 })}
      />
    );
    const light = instanceAs<THREE.RectAreaLight>(renderer.scene.findByType('RectAreaLight'));

    fireSceneRenderFrom(renderer.scene.instance as THREE.Scene, 50);
    expect(light.intensity).toBe(0);
  });

  it('places light at the transform origin', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <AreaLight3D
        node={makeNode({
          name: 'Pos',
          transform: {
            basis_x: { x: 1, y: 0, z: 0 },
            basis_y: { x: 0, y: 1, z: 0 },
            basis_z: { x: 0, y: 0, z: 1 },
            origin: { x: 3, y: 4, z: 5 },
          },
        })}
      />
    );
    const group = renderer.scene.findByProps({ name: 'Pos' });
    expect(group.instance.position.x).toBe(3);
    expect(group.instance.position.y).toBe(4);
    expect(group.instance.position.z).toBe(5);
  });
});

describe('<AreaLight3D> render layers', () => {
  it("carries the node's layers, which a ReflectionProbe cull_mask tests", async () => {
    const renderer = await ReactThreeTestRenderer.create(<AreaLight3D node={makeNode({ layers: 2 })} />);
    expect(visualLayersOf(renderer.scene.findByType('RectAreaLight').instance)).toBe(2);
  });
});

describe('AreaLight3D light_bake_mode, which a lightmapped surface reads', () => {
  it('flags a Static area light in its slot', async () => {
    const r = await ReactThreeTestRenderer.create(
      <AreaLight3D node={makeNode({ light_bake_mode: BakeMode.STATIC })} />
    );
    writeLightBakeModeUniforms(
      slottedLights(sceneLights(r.scene.instance as THREE.Scene), new THREE.PerspectiveCamera())
    );
    installLightBakeModeUniforms();
    expect(litUniformArray(AREA_LIGHT_STATICS)[0]).toBe(1);
  });
});
