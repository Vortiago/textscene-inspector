import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { UniformNode } from 'three/webgpu';
import { bindTexture, type BindTexture } from '../../uniforms/passTextures.js';
import { GODOT_DEFAULT_VISUAL_LAYERS } from '../../../godot/scene/visualLayers.js';
import { MAX_DIRECTIONAL_LIGHTS } from '../../../godot/rendering/lights/directionalShadow.js';
import type { TemplateUniform } from '../../template/templateUniforms.js';
import { writeBindings, type Binding, type WriterBinding } from '../../uniforms/bindingTable.js';
import { bindDirectionalShadowAtlas, sunColour, type DirectionalLight } from '../directionalLights.js';
import { bindPositionalLights, HELD_LIGHTS_SPECIALISATIONS } from './compatibilityLights.js';
import {
  addedPassUniform,
  DIRECTIONAL_SHADOW_FILTER_SPECIALISATION,
  specialiseDirectionalPasses,
} from './directionalPasses.js';
import { COMPATIBILITY_FOG_BINDINGS, specialiseFog } from './compatibilityFog.js';
import type { SceneTargets, SceneWriters, SceneWrite } from '../spatialTemplate.js';
import { addedShadowBindingsOf, SHADOW_BINDINGS, SHADOW_INDEX } from './directionalShadowRows.js';
import {
  bindRadianceMap,
  COMPATIBILITY_SKY_BINDINGS,
  RADIANCE_SPECIALISATION,
} from './compatibilityRadiance.js';
import { compatibilityFrame, shadowedSunsOf, sunAt, type CompatibilityFrame } from './compatibilityFrame.js';
import { isNonUniformScale } from '../instanceData.js';
import { bindBackBuffers, type SpatialScene } from '../spatialBindings.js';
import type { SpecialisedRender } from '../packedSpecialisation.js';
import { SCENE_DATA } from '../sceneDataBlock.js';
import type { SpatialOptions, TranspiledSpatial } from '../transpileSpatial.js';
import { INSTANCE_FLAGS_NON_UNIFORM_SCALE } from '../../../godot/rendering/forwardClustered.js';
import { cameraVisibleLayersOf } from '../../shadows/shadowPassHooks.js';
import { ALL_VISUAL_LAYERS } from '../../../godot/scene/visualLayers.js';

const LIGHTS = 'DirectionalLights.directional_lights';
const RADIANCE_BINDINGS = [RADIANCE_SPECIALISATION] as const;
const SHADOW_FILTER_BINDINGS = [DIRECTIONAL_SHADOW_FILTER_SPECIALISATION] as const;

/** No instance uniforms: `shader_uniforms_offset` of -1, as a uint. */
const NO_INSTANCE_UNIFORMS = 0xffffffff;

const NO_AMBIENT: Readonly<THREE.Vector4> = new THREE.Vector4(0, 0, 0, 0);

const sizeOf = perObject((_writer: object) => new THREE.Vector2());
const ambientOf = perObject((_writer: object) => new THREE.Vector4());
const cameraMatrixOf = perObject((_writer: object) => new THREE.Matrix4());

/** `_setup_environment` (rasterizer_scene_gles3.cpp:1506). */
const SCENE_BINDINGS: readonly WriterBinding<CompatibilityFrame>[] = [
  {
    uniform: `${SCENE_DATA}.projection_matrix`,
    godot: 'rasterizer_scene_gles3.cpp:1507-1511',
    /** @perFrame */
    value: (frame) => frame.projection,
  },
  {
    uniform: `${SCENE_DATA}.inv_projection_matrix`,
    godot: 'rasterizer_scene_gles3.cpp:1512',
    /** @perFrame */
    value: (frame) => frame.inverseProjection,
  },
  {
    uniform: `${SCENE_DATA}.inv_view_matrix`,
    godot: 'rasterizer_scene_gles3.cpp:1513',
    /** @perFrame */
    value: (frame, writer) => cameraMatrixOf(writer).copy(frame.camera.matrixWorld),
  },
  {
    uniform: `${SCENE_DATA}.view_matrix`,
    godot: 'rasterizer_scene_gles3.cpp:1514',
    /** @perFrame */
    value: (frame, writer) => cameraMatrixOf(writer).copy(frame.camera.matrixWorldInverse),
  },
  {
    uniform: `${SCENE_DATA}.main_cam_inv_view_matrix`,
    godot: 'rasterizer_scene_gles3.cpp:1515',
    /** @perFrame */
    value: (frame, writer) => cameraMatrixOf(writer).copy(frame.camera.matrixWorld),
  },
  {
    uniform: `${SCENE_DATA}.camera_visible_layers`,
    godot: 'rasterizer_scene_gles3.cpp:1516',
    /** @perFrame */
    value: ({ camera, shadowCast }) => (shadowCast ? ALL_VISUAL_LAYERS : cameraVisibleLayersOf(camera)),
  },
  {
    uniform: `${SCENE_DATA}.directional_light_count`,
    godot: 'rasterizer_scene_gles3.cpp:1532',
    /** @perFrame */
    value: (frame) => frame.baseSunCount,
  },
  {
    uniform: `${SCENE_DATA}.directional_shadow_count`,
    godot: 'rasterizer_scene_gles3.cpp:1535',
    /** @perFrame */
    value: (frame) => frame.shadowedSunCount,
  },
  /** @perFrame */
  { uniform: `${SCENE_DATA}.z_far`, godot: 'rasterizer_scene_gles3.cpp:1537', value: (f) => f.camera.far },
  /** @perFrame */
  { uniform: `${SCENE_DATA}.z_near`, godot: 'rasterizer_scene_gles3.cpp:1538', value: (f) => f.camera.near },
  {
    uniform: `${SCENE_DATA}.viewport_size`,
    godot: 'rasterizer_scene_gles3.cpp:1540-1541',
    /** @perFrame */
    value: (frame, writer) => sizeOf(writer).set(frame.width, frame.height),
  },
  {
    uniform: `${SCENE_DATA}.screen_pixel_size`,
    godot: 'rasterizer_scene_gles3.cpp:1543-1545',
    /** @perFrame */
    value: (frame, writer) => sizeOf(writer).set(1 / frame.width, 1 / frame.height),
  },
  /** @perFrame */
  { uniform: `${SCENE_DATA}.luminance_multiplier`, godot: 'rasterizer_scene_gles3.cpp:2351', value: () => 1 },
  /** @perFrame */
  { uniform: `${SCENE_DATA}.time`, godot: 'rasterizer_scene_gles3.cpp:1553', value: (frame) => frame.time },
  // With no Environment, Godot leaves the ambient zero and off.
  {
    uniform: `${SCENE_DATA}.ambient_light_color_energy`,
    godot: 'rasterizer_scene_gles3.cpp:1569, 1576-1581, 1622',
    /** @perFrame */
    value: (frame, writer) => {
      if (!frame.hasEnvironment) return NO_AMBIENT;
      const { ambientLight, sky } = frame;
      return ambientOf(writer).set(
        ambientLight.r,
        ambientLight.g,
        ambientLight.b,
        sky?.energyMultiplier ?? 1
      );
    },
  },
  {
    uniform: `${SCENE_DATA}.use_ambient_light`,
    godot: 'rasterizer_scene_gles3.cpp:1582, 1595, 1622',
    /** @perFrame */
    value: (frame) => frame.hasEnvironment,
  },
  {
    uniform: `${SCENE_DATA}.emissive_exposure_normalization`,
    godot: 'rasterizer_scene_gles3.cpp:1625',
    /** @perFrame */
    value: (frame) => frame.emissiveExposure,
  },
  {
    uniform: `${SCENE_DATA}.IBL_exposure_normalization`,
    godot: 'rasterizer_scene_gles3.cpp:1630-1635',
    /** @perFrame */
    value: ({ sky }) => sky?.iblExposure ?? 1,
  },
  // The previewer's frame applies the exposure, as Godot's post pass does for a frame it tone maps.
  /** @perFrame */
  { uniform: 'TonemapData.exposure', godot: 'rasterizer_scene_gles3.cpp:2400', value: () => 1 },
];

const NO_COLOR: Readonly<THREE.Color> = new THREE.Color(0, 0, 0);

/** One member of every sun's row, refilled in place on each draw. */
function sunMember<T>(
  member: string,
  godot: string,
  valueOf: (light: DirectionalLight, slot: number, frame: CompatibilityFrame) => T,
  empty: T
): WriterBinding<CompatibilityFrame> {
  const blank = new Array<T>(MAX_DIRECTIONAL_LIGHTS).fill(empty);
  const slotsOf = perObject((_writer: object) => new Array<T>(MAX_DIRECTIONAL_LIGHTS));
  return {
    uniform: `${LIGHTS}.${member}`,
    godot,
    /** @perFrame */
    value: (frame, writer) => {
      if (frame.directionalLights.length === 0) return blank;
      const slots = slotsOf(writer);
      for (let slot = 0; slot < MAX_DIRECTIONAL_LIGHTS; slot++) {
        const light = sunAt(frame, slot);
        slots[slot] = light ? valueOf(light, slot, frame) : empty;
      }
      return slots;
    },
  };
}

/** `DirectionalLightData` of each sun (`rasterizer_scene_gles3.cpp:1708-1745`). */
const SUN_BINDINGS: readonly WriterBinding<CompatibilityFrame>[] = [
  sunMember(
    'direction',
    'rasterizer_scene_gles3.cpp:1708-1712',
    (_, slot, frame) => frame.viewDirections[slot]!,
    new THREE.Vector3()
  ),
  // `enabled` is bit 0, which only a sky reads.
  sunMember('enabled_bake_mode', 'rasterizer_scene_gles3.cpp:1714', (light) => light.bakeMode << 1, 0),
  // Without physical light units, the energy takes PI.
  sunMember('energy', 'rasterizer_scene_gles3.cpp:1716-1722', (light) => light.energy * Math.PI, 0),
  sunMember(
    'color',
    'rasterizer_scene_gles3.cpp:1728-1731',
    (light, slot, frame) => sunColour(light, slot, frame.viewDirections),
    NO_COLOR
  ),
  sunMember('size', 'rasterizer_scene_gles3.cpp:1733-1734', (light) => light.size, 0),
  sunMember('specular', 'rasterizer_scene_gles3.cpp:1736', (light) => light.specular, 0),
  sunMember('mask', 'rasterizer_scene_gles3.cpp:1738', (light) => light.cullMask >>> 0, 0),
  sunMember(
    'shadow_opacity',
    'rasterizer_scene_gles3.cpp:1740-1742',
    (light) => light.shadow?.opacity ?? 0,
    0
  ),
];

const SECOND_SUN = addedPassUniform(1, 'direction');

/** @perFrame */
export function writeCompatibilityBindings(
  spatial: TranspiledSpatial,
  scene: SpatialScene,
  writers: SceneWriters | null = spatial.uniforms,
  bind: BindTexture | null = bindTexture,
  pass?: SceneWrite,
  targets: SceneTargets = spatial
): void {
  // These plain uniforms belong to the material. A host can override them in the draw hook.
  const { uniforms, textures } = targets;
  const hasSecondSun = spatial.uniforms.has(SECOND_SUN);
  if (writers || hasSecondSun) {
    const frame = compatibilityFrame(scene, pass, spatial.uniforms);
    if (writers) {
      writeBindings(SCENE_BINDINGS, writers, frame);
      writeBindings(SUN_BINDINGS, writers, frame);
      writeBindings(SHADOW_BINDINGS, writers, frame);
      writeBindings(COMPATIBILITY_FOG_BINDINGS, writers, scene);
      writeBindings(COMPATIBILITY_SKY_BINDINGS, writers, scene);
    }
    if (hasSecondSun) writeBindings(addedShadowBindingsOf(frame.viewDirections), uniforms, frame);
  }
  writeBindings(SHADOW_INDEX, uniforms, undefined);
  if (bind) {
    bindDirectionalShadowAtlas(textures, scene.directionalShadowAtlas, bind);
    bindRadianceMap(textures, scene, bind);
    if (targets.textures === spatial.textures) bindBackBuffers(spatial, scene.backBuffers, bind);
  }
  bindPositionalLights(spatial, scene, targets, pass);
}

/**
 * Writes the light passes and fog a Compatibility program folds, before three keys it.
 * @perFrame
 */
export function specialiseCompatibility(spatial: TranspiledSpatial, render: SpecialisedRender): void {
  specialiseDirectionalPasses(spatial.specialisations, shadowedSunsOf(render.directionalLights));
  writeBindings(SHADOW_FILTER_BINDINGS, spatial.specialisations, render);
  specialiseFog(spatial.specialisations, render);
  writeBindings(RADIANCE_BINDINGS, spatial.specialisations, render);
  writeBindings(HELD_LIGHTS_SPECIALISATIONS, spatial.specialisations, render);
}

/** The uniforms Godot sets for each draw of an uncompressed surface (rasterizer_scene_gles3.cpp:3732). */
export function bindCompatibilityDraws(
  uniforms: ReadonlyMap<string, TemplateUniform>,
  { instanceLayers = () => GODOT_DEFAULT_VISUAL_LAYERS }: SpatialOptions
): void {
  /** @notPerFrame a surface binds its draw uniforms once */
  const perDraw = (name: string, valueOf: (object: THREE.Object3D) => unknown) =>
    (uniforms.get(name) as UniformNode<unknown> | undefined)?.onObjectUpdate(({ object }) =>
      valueOf(object!)
    );
  perDraw('world_transform', (object) => object.matrixWorld);
  perDraw('model_flags', (object) =>
    isNonUniformScale(object.matrixWorld) ? INSTANCE_FLAGS_NON_UNIFORM_SCALE : 0
  );
  perDraw('instance_offset', () => NO_INSTANCE_UNIFORMS);
  perDraw('layer_mask', instanceLayers);
  writeBindings(UNCOMPRESSED_SURFACE, uniforms, undefined);
}

/** The compression uniforms of an uncompressed surface, the same for every draw. */
const UNCOMPRESSED_SURFACE: readonly Binding<undefined>[] = [
  {
    uniform: 'compressed_aabb_position',
    godot: 'rasterizer_scene_gles3.cpp:3740',
    /** @notPerFrame assigned once by bindCompatibilityDraws while building the material */
    value: () => new THREE.Vector3(0, 0, 0),
  },
  {
    uniform: 'compressed_aabb_size',
    godot: 'rasterizer_scene_gles3.cpp:3741',
    /** @notPerFrame assigned once by bindCompatibilityDraws while building the material */
    value: () => new THREE.Vector3(1, 1, 1),
  },
  {
    uniform: 'uv_scale',
    godot: 'rasterizer_scene_gles3.cpp:3742',
    /** @notPerFrame assigned once by bindCompatibilityDraws while building the material */
    value: () => new THREE.Vector4(0, 0, 0, 0),
  },
];
