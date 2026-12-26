import * as THREE from 'three';
import { GODOT_SHADER_QUALITY, type ShaderQuality } from './packedSpecialisation.js';
import { SHADOW_QUALITIES } from '../../godot/rendering/lights/softShadowKernel.js';
import type { NodeFrame, TextureNode, UniformNode } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import type { EnvironmentFog } from '../pipeline/environmentFog.js';
import {
  SCENE_BINDINGS,
  beforeEachDraw,
  fitForward,
  specialiseSpatial,
  writeSpatialBindings,
} from './spatialBindings.js';
import { EVERY_SCREEN_SPACE_EFFECT } from './sceneFeatures.testkit.js';
import { textureUnitDropOf } from './textureUnitFit.js';
import { spatialFrameOf } from './spatialFrame.js';
import { compatibilityFrame } from './compatibility/compatibilityFrame.js';
import { renderInGodotRows } from '../pipeline/godotRows.js';
import { disposeSpatial, transpileSpatial } from './transpileSpatial.js';
import type { MultiMeshFormat } from '../../godot/scene/multiMesh.js';
import { rowTextureHolding } from '../template/rowStore.js';
import {
  hasDirectionalSoftShadowAngle,
  type DirectionalLight,
  type DirectionalShadow,
  type DirectionalShadowAtlasTextures,
} from './directionalLights.js';
import type { RoughnessLimiter } from '../../godot/rendering/roughnessLimiter.js';
import { comparedTextureOf } from '../language/comparedTextures.js';
import type { ShadowCast } from '../pipeline/shadowCasters.js';
import { SceneDataFlag } from '../../godot/rendering/sceneDataFlags.js';

const UNSHADED = 'shader_type spatial;\nrender_mode unshaded;\nvoid fragment() {\n\tALBEDO = vec3(0.6);\n}\n';

const HARD = SHADOW_QUALITIES[0]!;
const ULTRA = SHADOW_QUALITIES[5]!;

describe('a draw of a live camera', () => {
  function sceneOf(camera: THREE.PerspectiveCamera) {
    return {
      camera,
      time: 0,
      width: 640,
      height: 360,
      ambientLight: new THREE.Color(),
      hasEnvironment: false,
      emissiveExposure: 1,
      directionalLights: [],
    };
  }

  it('keeps the lit program when each decal atlas arrives and leaves', () => {
    const spatial = transpileSpatial(LIT);
    const scene = sceneOf(new THREE.PerspectiveCamera());
    const render = {
      directionalLights: [],
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      pairedLights: { hasProjector: true, hasSoftShadows: false },
    };
    const key = () => spatial.material.customProgramCacheKey();
    specialiseSpatial(spatial, { ...render, holdsDecals: false });
    writeSpatialBindings(spatial, scene);
    const withoutDecals = key();
    specialiseSpatial(spatial, { ...render, holdsDecals: true });
    const withDecals = key();
    expect(withDecals).not.toBe(withoutDecals);
    const defaults = ['decal_atlas', 'decal_atlas_srgb', 'light_projector_atlas'].map(
      (name) => [name, spatial.textures.get(name)!.value] as const
    );

    const linearAtlas = new THREE.Texture();
    const atlas = new THREE.Texture();
    atlas.colorSpace = THREE.SRGBColorSpace;
    const lightProjectorAtlas = atlas.clone();
    lightProjectorAtlas.minFilter = THREE.LinearFilter;
    const decals = { sources: [], linearAtlas, atlas };
    writeSpatialBindings(spatial, { ...scene, decals, lightProjectorAtlas });
    expect(spatial.textures.get('decal_atlas')?.value).toBe(linearAtlas);
    expect(spatial.textures.get('decal_atlas_srgb')?.value).toBe(atlas);
    expect(spatial.textures.get('light_projector_atlas')?.value).toBe(lightProjectorAtlas);
    expect(key()).toBe(withDecals);

    writeSpatialBindings(spatial, scene);
    for (const [name, value] of defaults) expect(spatial.textures.get(name)!.value).toBe(value);
    expect(key()).toBe(withDecals);
    specialiseSpatial(spatial, { ...render, holdsDecals: false });
    expect(key()).toBe(withoutDecals);
    disposeSpatial(spatial);
  });

  it('shares the projection across pose and pass changes, replacing both matrices on a lens edit', () => {
    const camera = new THREE.PerspectiveCamera(53, 16 / 9, 0.03, 270);
    const scene = sceneOf(camera);
    const first = spatialFrameOf(scene, false);
    const projection = first.projection.clone();
    const inverse = first.inverseProjection.clone();
    spatialFrameOf(sceneOf(new THREE.PerspectiveCamera(71)), true);
    camera.position.x = 3;
    const next = spatialFrameOf(scene, true);
    expect(next.camera.matrixWorld.elements[12]).toBe(3);
    expect(next.isAlphaPass).toBe(true);
    expect(next.projection).toBe(first.projection);
    expect(next.inverseProjection).toBe(first.inverseProjection);
    camera.zoom = 2;
    camera.updateProjectionMatrix();
    const zoomed = spatialFrameOf(scene, false);
    expect(zoomed.projection.elements[0]).toBe(2 * projection.elements[0]!);
    expect(zoomed.inverseProjection.elements[0]).toBe(inverse.elements[0]! / 2);
    expect(first.projection).toEqual(projection);
    expect(first.inverseProjection).toEqual(inverse);
    camera.setViewOffset(640, 360, 33, 40, 640, 360);
    const offset = spatialFrameOf(scene, false);
    expect(offset.projection.elements[9]).not.toBe(zoomed.projection.elements[9]);
    expect(offset.inverseProjection).not.toEqual(zoomed.inverseProjection);
    const renderer = {
      render() {
        expect(spatialFrameOf(scene, true).projection).toBe(offset.projection);
      },
    } as unknown as THREE.WebGLRenderer;
    renderInGodotRows(renderer, new THREE.Scene(), camera);
    const shadowCast: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 1, usesPancake: false };
    const shadow = spatialFrameOf({ ...scene, shadowCast }, false);
    expect(shadow.projection).not.toEqual(offset.projection);
    expect(spatialFrameOf(scene, false).projection).toEqual(offset.projection);
  });

  it('reads inherited scene inputs at every draw in both rendering methods', () => {
    const base = sceneOf(new THREE.PerspectiveCamera());
    const scene = Object.create(base) as typeof base;
    for (const time of [1, 2]) {
      base.time = time;
      for (const frame of [spatialFrameOf(scene, false), compatibilityFrame(scene)]) {
        expect(frame.time).toBe(time);
        expect(frame.ambientLight).toBe(base.ambientLight);
        expect(frame.camera).toBe(base.camera);
      }
    }
  });

  it('keeps scene vectors and projection lists through other draws and rereads live values', () => {
    const camera = new THREE.PerspectiveCamera();
    const scene = {
      ...sceneOf(camera),
      shadowViewport: new THREE.Vector2(640, 320),
      shadowScreen: new THREE.Vector2(800, 400),
    };
    const read = (name: string) => {
      const binding = SCENE_BINDINGS.find((entry) => entry.uniform === 'scene_data_block.data.' + name)!;
      return binding.value(spatialFrameOf(scene, false));
    };
    const viewport = read('viewport_size') as THREE.Vector2;
    const pixel = read('screen_pixel_size') as THREE.Vector2;
    const ambient = read('ambient_light_color_energy') as THREE.Vector4;
    const view = read('projection_matrix_view') as THREE.Matrix4[];
    const inverse = read('inv_projection_matrix_view') as THREE.Matrix4[];
    const other = spatialFrameOf(sceneOf(new THREE.PerspectiveCamera(64)), true);
    for (const binding of SCENE_BINDINGS) binding.value(other);
    expect(read('viewport_size')).toBe(viewport);
    expect(read('screen_pixel_size')).toBe(pixel);
    expect(read('ambient_light_color_energy')).toBe(ambient);
    expect(read('projection_matrix_view')).toBe(view);
    expect(read('inv_projection_matrix_view')).toBe(inverse);
    scene.shadowScreen.set(128, 256);
    scene.shadowViewport.set(-0, 32);
    scene.ambientLight.setRGB(0.2, 0.45, 0.1);
    camera.zoom = 1.5;
    camera.updateProjectionMatrix();
    expect(read('viewport_size')).toEqual(new THREE.Vector2(-0, 32));
    expect(read('screen_pixel_size')).toEqual(new THREE.Vector2(1 / 128, 1 / 256));
    expect(read('ambient_light_color_energy')).toEqual(new THREE.Vector4(0.2, 0.45, 0.1, 1));
    expect(read('projection_matrix_view')).not.toEqual(view);
    expect(read('inv_projection_matrix_view')).not.toEqual(inverse);
    expect(viewport.toArray()).toEqual([640, 320]);
    expect(pixel.toArray()).toEqual([1 / 800, 1 / 400]);
    expect(ambient.toArray()).toEqual([1, 1, 1, 1]);
    scene.shadowViewport.x = 0;
    expect((read('viewport_size') as THREE.Vector2).x).toBe(0);
  });

  it('updates the Compatibility lens and its inverse together after a view offset or zoom', () => {
    const camera = new THREE.PerspectiveCamera(59, 1.25, 0.1, 300);
    const scene = sceneOf(camera);
    const initial = compatibilityFrame(scene);
    const projection = initial.projection.clone();
    compatibilityFrame(sceneOf(new THREE.PerspectiveCamera(75)));
    camera.position.y = 2;
    const moved = compatibilityFrame(scene);
    expect(moved.projection).toBe(initial.projection);
    expect(moved.inverseProjection).toBe(initial.inverseProjection);
    camera.zoom = 1.5;
    camera.setViewOffset(800, 640, 10, 8, 740, 600);
    const offset = compatibilityFrame(scene);
    expect(offset.projection).not.toEqual(projection);
    expect(offset.inverseProjection).toEqual(offset.projection.clone().invert());
    expect(initial.projection).toEqual(projection);
    expect(initial.inverseProjection).toEqual(projection.clone().invert());
  });

  it('keeps the bound view matrices of other draws intact when a live camera moves', () => {
    const spatial = transpileSpatial(UNSHADED);
    const camera = new THREE.PerspectiveCamera();
    const scene = sceneOf(camera);
    const view = (field: string) =>
      (spatial.uniforms.get('scene_data_block.data.' + field) as UniformNode<unknown>).value as THREE.Matrix4;
    const columns = ({ elements: e }: THREE.Matrix4) => [
      e[0],
      e[4],
      e[8],
      e[12],
      e[1],
      e[5],
      e[9],
      e[13],
      e[2],
      e[6],
      e[10],
      e[14],
      0,
      0,
      0,
      0,
    ];
    camera.rotation.set(0.5, -0.2, 0.6);
    camera.position.set(2, 3, 4);
    writeSpatialBindings(spatial, scene);
    const first = view('view_matrix');
    const firstInverse = view('inv_view_matrix');
    const firstMain = view('main_cam_inv_view_matrix');
    const savedMain = camera.matrixWorld.clone();
    expect(firstMain).toEqual(savedMain);
    expect(firstMain).not.toBe(camera.matrixWorld);
    const saved = columns(camera.matrixWorldInverse);
    writeSpatialBindings(spatial, sceneOf(new THREE.PerspectiveCamera()));
    expect(view('view_matrix')).not.toEqual(first);
    writeSpatialBindings(spatial, scene);
    expect(view('view_matrix')).toBe(first);
    expect(view('inv_view_matrix')).toBe(firstInverse);
    expect(view('main_cam_inv_view_matrix')).toBe(firstMain);
    expect(first.elements).toEqual(saved);
    expect(view('inv_view_matrix').elements).toEqual(columns(camera.matrixWorld));
    camera.position.x = -6;
    writeSpatialBindings(spatial, scene);
    expect(view('view_matrix')).not.toBe(first);
    expect(view('main_cam_inv_view_matrix')).not.toBe(firstMain);
    expect(view('main_cam_inv_view_matrix')).toEqual(camera.matrixWorld);
    expect(firstMain).toEqual(savedMain);
    expect(view('view_matrix').elements).toEqual(columns(camera.matrixWorldInverse));
    expect(view('inv_view_matrix').elements).toEqual(columns(camera.matrixWorld));
    expect(first.elements).toEqual(saved);
  });
});

interface WrittenScene {
  fog?: EnvironmentFog;
  directionalShadowAtlas?: DirectionalShadowAtlasTextures;
  directionalLights?: readonly DirectionalLight[];
  source?: string;
  roughnessLimiter?: RoughnessLimiter;
  quality?: ShaderQuality;
  shadowCast?: ShadowCast;
  shadowViewport?: THREE.Vector2;
  shadowScreen?: THREE.Vector2;
  mainCamera?: THREE.Camera;
}

function written({
  fog,
  directionalLights = [],
  source = UNSHADED,
  roughnessLimiter,
  directionalShadowAtlas,
  quality,
  shadowCast,
  shadowViewport,
  shadowScreen,
  mainCamera,
}: WrittenScene = {}) {
  const spatial = transpileSpatial(source);
  const camera = new THREE.PerspectiveCamera(75, 2, 0.05, 4000);
  camera.position.set(0, 1, 3);
  const ambientLight = new THREE.Color(0.1, 0.2, 0.3);
  writeSpatialBindings(spatial, {
    camera,
    width: 128,
    height: 64,
    time: 2.5,
    ambientLight,
    emissiveExposure: 0.25,
    hasEnvironment: true,
    fog,
    directionalLights,
    roughnessLimiter,
    directionalShadowAtlas,
    ...(quality && { quality }),
    ...(shadowCast && { shadowCast, drawsColour: false }),
    ...(shadowViewport && { shadowViewport }),
    ...(shadowScreen && { shadowScreen }),
    ...(mainCamera && { mainCamera }),
  });
  specialiseSpatial(spatial, {
    fog,
    drawsDirectionalSoftShadows: hasDirectionalSoftShadowAngle(directionalLights),
    directionalLights,
    holdsReflectionProbes: false,
    ...(quality && { quality }),
  });
  const value = (name: string) =>
    (spatial.uniforms.get(`scene_data_block.data.${name}`) as UniformNode<unknown>).value;
  const specialisation = (name: string) => spatial.specialisations.get(name)!.value;
  const light = (member: string) =>
    (spatial.uniforms.get(`directional_lights.data.${member}`) as { array: unknown[] }).array;
  return { spatial, camera, value, specialisation, light };
}

/** A depth fog with no depth end, so it ends at the far plane. */
const DEPTH_FOG: EnvironmentFog = {
  lightColor: new THREE.Color(0.5, 0.25, 1),
  lightEnergy: 2,
  mode: 1,
  density: 0.4,
  height: -1,
  heightDensity: 0.5,
  depthCurve: 1.5,
  depthBegin: 10,
  depthEnd: 0,
  sunScatter: 0,
  skyAffect: 1,
  aerialPerspective: 0.5,
};

describe('writeSpatialBindings', () => {
  it("writes Godot's projection: y flipped, and depth from 1 at the near plane to 0 at the far one", () => {
    const { camera, value } = written();
    const projection = value('projection_matrix') as THREE.Matrix4;
    const near = new THREE.Vector4(0, 0, -camera.near, 1).applyMatrix4(projection);
    const far = new THREE.Vector4(0, 0, -camera.far, 1).applyMatrix4(projection);
    expect(near.z / near.w).toBeCloseTo(1, 6);
    expect(far.z / far.w).toBeCloseTo(0, 6);
    expect(projection.elements[5]).toBe(Math.fround(-camera.projectionMatrix.elements[5]!));
  });

  it("writes the camera's transform as rows, with the origin in the last lane", () => {
    const columns = (written().value('inv_view_matrix') as THREE.Matrix4).elements;
    expect([columns[3], columns[7], columns[11]]).toEqual([0, 1, 3]);
    expect(columns.slice(12)).toEqual([0, 0, 0, 0]);
  });

  it('writes the size, the time, and the ambient light', () => {
    const { value } = written();
    expect((value('viewport_size') as THREE.Vector2).toArray()).toEqual([128, 64]);
    expect((value('screen_pixel_size') as THREE.Vector2).toArray()).toEqual([1 / 128, 1 / 64]);
    expect(value('time')).toBe(2.5);
    expect((value('ambient_light_color_energy') as THREE.Vector4).toArray()).toEqual([0.1, 0.2, 0.3, 1]);
  });

  it("writes the camera attributes' exposure as the emission's", () => {
    expect(written().value('emissive_exposure_normalization')).toBe(0.25);
  });
});

describe('the shader quality bits', () => {
  const DECAL_USE_MIPMAPS = 1 << 4;
  const USE_LIGHTMAP_BICUBIC_FILTER = 1 << 7;
  const PROJECTOR_USE_MIPMAPS = 1 << 5;

  it("sets the decal mipmaps and the lightmap bicubic filter at Godot's project defaults", () => {
    const packed = written().specialisation('pso_sc_packed_0') as number;
    expect(packed & (DECAL_USE_MIPMAPS | USE_LIGHTMAP_BICUBIC_FILTER)).toBe(
      DECAL_USE_MIPMAPS | USE_LIGHTMAP_BICUBIC_FILTER
    );
  });

  it('clears both for a decal filter without mipmaps and no bicubic filter', () => {
    const quality = { ...GODOT_SHADER_QUALITY, decalsUseMipmaps: false, usesLightmapBicubicFilter: false };
    const packed = written({ quality }).specialisation('pso_sc_packed_0') as number;
    expect(packed & (DECAL_USE_MIPMAPS | USE_LIGHTMAP_BICUBIC_FILTER)).toBe(0);
  });

  it('clears the projector mipmaps for a light projector filter without mipmaps', () => {
    const quality = { ...GODOT_SHADER_QUALITY, projectorsUseMipmaps: false };
    const packed = written({ quality }).specialisation('pso_sc_packed_0') as number;
    expect(packed & PROJECTOR_USE_MIPMAPS).toBe(0);
  });
});

describe('the fog bindings', () => {
  it('leaves the fog flag and the depth fog off with no fog', () => {
    const { value, specialisation } = written();
    expect((value('flags') as number) & (1 << 4)).toBe(0);
    expect((specialisation('pso_sc_packed_0') as number) & (1 << 6)).toBe(0);
  });

  it('turns on the fog flag and the depth fog bit for a depth fog', () => {
    const { value, specialisation } = written({ fog: DEPTH_FOG });
    expect((value('flags') as number) & (1 << 4)).toBe(1 << 4);
    expect((specialisation('pso_sc_packed_0') as number) & (1 << 6)).toBe(1 << 6);
  });

  it('emits the stages again for the program of a depth fog', () => {
    const spatial = transpileSpatial(UNSHADED);
    const before = spatial.material.fragmentNode;
    specialiseSpatial(spatial, {
      fog: DEPTH_FOG,
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      directionalLights: [],
    });
    expect(spatial.material.fragmentNode).not.toBe(before);
  });

  it('ends a depth fog with no end at the far plane', () => {
    const { value } = written({ fog: DEPTH_FOG });
    expect([value('fog_depth_begin'), value('fog_depth_end')]).toEqual([10, 4000]);
  });

  it('writes the light colour times its energy', () => {
    expect((written({ fog: DEPTH_FOG }).value('fog_light_color') as THREE.Vector3).toArray()).toEqual([
      1, 0.5, 2,
    ]);
  });

  it("writes the fog's aerial perspective", () => {
    expect(written({ fog: DEPTH_FOG }).value('fog_aerial_perspective')).toBe(0.5);
  });
});

const LIT = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = vec3(0.6);\n}\n';

/** A sun shining down and towards -Z: its +Z axis points up and back. */
const SUN: DirectionalLight = {
  direction: new THREE.Vector3(0, 1, 1).normalize(),
  energy: -2,
  color: new THREE.Color(0.5, 0.25, 1),
  specular: 0.7,
  size: 0.01,
  cullMask: 0xfffffffe,
  bakeMode: 1,
  volumetricFogEnergy: 3,
};

describe('the decal and probe folds', () => {
  it('keeps the staged program of a lit material in a scene that holds no decal or probe', () => {
    const spatial = transpileSpatial(LIT);
    const before = spatial.material.fragmentNode;
    specialiseSpatial(spatial, {
      drawsDirectionalSoftShadows: false,
      directionalLights: [],
      holdsDecals: false,
      holdsReflectionProbes: false,
    });
    expect(spatial.material.fragmentNode).toBe(before);
  });
});

describe('fitForward', () => {
  /** A lit spatial specialised for a render with every screen-space effect. */
  function spatialShowingEffects() {
    const spatial = transpileSpatial(LIT);
    specialiseSpatial(spatial, {
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      directionalLights: [],
      screenSpaceEffects: EVERY_SCREEN_SPACE_EFFECT,
    });
    return spatial;
  }

  it('answers that a program at the limit fits (edge case)', () => {
    expect(fitForward(spatialShowingEffects(), 16, 16, () => 16)).toBe(true);
  });

  it('answers that a program past the limit fits once it drops a feature', () => {
    expect(fitForward(spatialShowingEffects(), 17, 16, () => 16)).toBe(true);
  });

  it('specialises a program past the limit again', () => {
    const spatial = spatialShowingEffects();
    const before = spatial.material.fragmentNode;

    fitForward(spatial, 17, 16, () => 16);

    expect(spatial.material.fragmentNode).not.toBe(before);
  });

  it('drops the first scene feature from a program one sampler past the limit', () => {
    const spatial = spatialShowingEffects();

    fitForward(spatial, 17, 16, () => 16);

    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
  });

  it('drops again while the program it builds again stays past the limit', () => {
    const rebuild = vi.fn().mockReturnValueOnce(17).mockReturnValueOnce(16);
    const spatial = spatialShowingEffects();

    fitForward(spatial, 18, 16, rebuild);

    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR', 'SSIL']);
  });

  it('answers that no program fits when every drop stays past the limit', () => {
    expect(fitForward(spatialShowingEffects(), 30, 16, () => 30)).toBe(false);
  });

  it('keeps what an earlier fit dropped when a later fit finds no program that fits', () => {
    const spatial = spatialShowingEffects();
    fitForward(spatial, 17, 16, () => 16);

    fitForward(spatial, 30, 16, () => 30);

    expect(textureUnitDropOf(spatial)?.features).toEqual(['SSR']);
  });

  it('specialises a program for its features again when no program the fit builds fits', () => {
    const spatial = spatialShowingEffects();
    const specialised = () => [...spatial.specialisations].map(([name, { value }]) => [name, value]);
    const before = specialised();

    fitForward(spatial, 30, 16, () => 30);

    expect(specialised()).toEqual(before);
  });

  it('builds the program for its features again when no program the fit builds fits', () => {
    const spatial = spatialShowingEffects();
    const specialised = () => [...spatial.specialisations].map(([name, { value }]) => [name, value]);
    const before = specialised();
    const builtFor: ReturnType<typeof specialised>[] = [];

    fitForward(spatial, 30, 16, () => {
      builtFor.push(specialised());
      return 30;
    });

    expect(builtFor.at(-1)).toEqual(before);
  });

  it('builds nothing again when its fit drops nothing (edge case)', () => {
    const spatial = transpileSpatial(LIT);
    specialiseSpatial(spatial, {
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      directionalLights: [],
    });
    const rebuild = vi.fn(() => 17);

    fitForward(spatial, 17, 16, rebuild);

    expect(rebuild).not.toHaveBeenCalled();
  });

  it('refuses a spatial with no render yet', () => {
    expect(fitForward(transpileSpatial(LIT), 17, 16, () => 16)).toBe(false);
  });

  it('refuses a render that shows no scene feature (edge case)', () => {
    const spatial = transpileSpatial(LIT);
    specialiseSpatial(spatial, {
      drawsDirectionalSoftShadows: false,
      holdsReflectionProbes: false,
      directionalLights: [],
    });

    expect(fitForward(spatial, 17, 16, () => 16)).toBe(false);
  });
});

describe('the directional light bindings', () => {
  it('counts the lights that light surfaces', () => {
    expect(written({ directionalLights: [SUN, SUN], source: LIT }).value('directional_light_count')).toBe(2);
  });

  it("turns the light's direction into view space", () => {
    const [direction] = written({ directionalLights: [SUN], source: LIT }).light(
      'direction'
    ) as THREE.Vector3[];
    const camera = new THREE.PerspectiveCamera();
    camera.position.set(0, 1, 3);
    camera.updateMatrixWorld();
    const expected = SUN.direction.clone().transformDirection(camera.matrixWorldInverse);
    expect(direction!.toArray()).toEqual(expected.toArray());
  });

  it('writes the energy times PI, the sign kept, as Godot does without physical light units', () => {
    expect(written({ directionalLights: [SUN], source: LIT }).light('energy')[0]).toBeCloseTo(
      -2 * Math.PI,
      12
    );
  });

  it("writes the light's own values unchanged", () => {
    const { light } = written({ directionalLights: [SUN], source: LIT });
    const own = ['specular', 'size', 'mask', 'bake_mode', 'volumetric_fog_energy'].map((m) => light(m)[0]);
    expect(own).toEqual([0.7, 0.01, 0xfffffffe, 1, 3]);
  });

  it('casts no shadow from a light without one', () => {
    expect(written({ directionalLights: [SUN], source: LIT }).light('shadow_opacity')[0]).toBe(0);
  });

  it('zeroes each slot past the last light, so a light that leaves lights nothing', () => {
    expect(
      written({ directionalLights: [SUN], source: LIT })
        .light('energy')
        .slice(1)
    ).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });

  it('turns on the roughness limiter in the opaque pass only', () => {
    const limiter = (source: string) => (written({ source }).value('flags') as number) & (1 << 3);
    expect(limiter(LIT)).toBe(1 << 3);
    expect(limiter(LIT.replace('vec3(0.6);', 'vec3(0.6);\n\tALPHA = 0.5;'))).toBe(0);
  });

  it('leaves the roughness limiter off when the project turns it off', () => {
    const roughnessLimiter = { isEnabled: false, amount: 0.25, limit: 0.18 };
    expect((written({ source: LIT, roughnessLimiter }).value('flags') as number) & (1 << 3)).toBe(0);
  });

  it("writes the project's roughness limiter amount and limit", () => {
    const { value } = written({
      source: LIT,
      roughnessLimiter: { isEnabled: true, amount: 1.5, limit: 0.5 },
    });
    expect([value('roughness_limiter_amount'), value('roughness_limiter_limit')]).toEqual([1.5, 0.5]);
  });
});

describe('beforeEachDraw', () => {
  /** A spatial shader whose scene the object update of three's node handler writes before each draw. */
  function eachDraw() {
    let renderId = 0;
    const spatial = transpileSpatial(UNSHADED);
    const drawnObjects: THREE.Object3D[] = [];
    const drawnMaterials: THREE.Material[] = [];
    beforeEachDraw(spatial, ({ camera, object, material }) => {
      drawnObjects.push(object);
      drawnMaterials.push(material);
      writeSpatialBindings(spatial, {
        camera: camera as THREE.PerspectiveCamera,
        width: 32,
        height: 16,
        time: 1,
        ambientLight: new THREE.Color(),
        emissiveExposure: 1,
        hasEnvironment: true,
        directionalLights: [],
      });
    });
    const uniform = (name: string) => spatial.uniforms.get(`scene_data_block.data.${name}`)!;
    return {
      draw: (
        camera: THREE.Camera,
        object: THREE.Object3D = new THREE.Mesh(),
        material: THREE.Material = spatial.material
      ) =>
        spatial.drawHooks.run({
          renderId: ++renderId,
          camera,
          object,
          material,
        } as unknown as NodeFrame),
      value: (name: string) => (uniform(name) as UniformNode<unknown>).value,
      drawnObjects,
      drawnMaterials,
    };
  }

  it('writes the scene of the camera a draw renders through', () => {
    const { draw, value } = eachDraw();
    draw(new THREE.PerspectiveCamera(60, 2, 0.5, 90));
    expect([value('z_near'), value('z_far')]).toEqual([0.5, 90]);
    expect((value('viewport_size') as THREE.Vector2).toArray()).toEqual([32, 16]);
  });

  it("writes the next draw's camera over the last one's", () => {
    const { draw, value } = eachDraw();
    draw(new THREE.PerspectiveCamera(60, 2, 0.5, 90));
    draw(new THREE.PerspectiveCamera(60, 2, 2, 40));
    expect([value('z_near'), value('z_far')]).toEqual([2, 40]);
  });

  it('hands on the object the draw renders', () => {
    const { draw, drawnObjects } = eachDraw();
    const mesh = new THREE.Mesh();
    draw(new THREE.PerspectiveCamera(), mesh);
    expect(drawnObjects).toEqual([mesh]);
  });

  it('hands on the material the draw renders with, so a depth draw is told apart', () => {
    const { draw, drawnMaterials } = eachDraw();
    const depth = new THREE.MeshDepthMaterial();
    draw(new THREE.PerspectiveCamera(), new THREE.Mesh(), depth);
    expect(drawnMaterials).toEqual([depth]);
  });
});

describe('the instance buffer of a transpiled spatial shader', () => {
  /** The words the draw of `object` binds, as three's node handler asks before the draw. */
  const drawnFloats = (object: THREE.Object3D, spatial = written().spatial) => {
    object.updateMatrixWorld();
    const block = spatial.uniformBlocks.get('instances')!;
    const words = block.node.wordsOf({ renderId: 1, object } as unknown as NodeFrame)!;
    return new Float32Array(words.words.buffer);
  };

  it('binds the transform of the object it is about to draw', () => {
    const object = new THREE.Mesh();
    object.position.set(4, 5, 6);
    expect([...drawnFloats(object).slice(0, 12)]).toEqual([1, 0, 0, 4, 0, 1, 0, 5, 0, 0, 1, 6]);
  });

  it("binds an InstancedMesh's own transform, as Godot stores a MultiMesh's", () => {
    const instanced = new THREE.InstancedMesh(new THREE.BufferGeometry(), undefined, 2);
    instanced.position.set(4, 5, 6);
    expect([...drawnFloats(instanced).slice(0, 4)]).toEqual([1, 0, 0, 4]);
  });

  it.each([
    ['Points', new THREE.Points()],
    ['LineSegments', new THREE.LineSegments()],
  ])("binds the instance of a %s, as Godot's point and line surfaces draw", (_type, object) => {
    object.position.set(4, 5, 6);
    expect([...drawnFloats(object).slice(0, 4)]).toEqual([1, 0, 0, 4]);
  });

  it('binds each object its own words, so a draw between two of one program uploads nothing', () => {
    const { spatial } = written();
    const block = spatial.uniformBlocks.get('instances')!;
    const [first, second] = [new THREE.Mesh(), new THREE.Mesh()];
    second.position.x = 1;
    const wordsOf = (object: THREE.Object3D) =>
      block.node.wordsOf({ renderId: 1, object } as unknown as NodeFrame)!;
    const firstWords = wordsOf(first);
    const version = firstWords.version;
    wordsOf(second);
    expect(wordsOf(first)).toBe(firstWords);
    expect(firstWords.version).toBe(version);
  });
});

/** Split `split`'s world-to-atlas matrix: a scale and an offset that tell the splits apart. */
const splitMatrix = (split: number) =>
  new THREE.Matrix4().makeScale(0.5, 0.25, 0.125).setPosition(split * 0.25, 0.5, 0.5);

const SHADOW: DirectionalShadow = {
  opacity: 0.75,
  softShadowScale: 3,
  softShadowAngle: 0.2,
  blendSplits: true,
  fade: { from: 80, to: 100 },
  splitEnds: [10, 25, 60, 100],
  depthBiases: [0.1, 0.2, 0.3, 0.4],
  normalBiases: [0.01, 0.02, 0.03, 0.04],
  transmittanceBiases: [0.5, 0.6, 0.7, 0.8],
  rangeBegins: [12, 14, 16, 18],
  zRanges: [30, 40, 50, 60],
  splitMatrix,
};

const SHADOWED_SUN: DirectionalLight = { ...SUN, shadow: SHADOW };

describe('the directional shadow bindings', () => {
  const shadowed = () => written({ directionalLights: [SUN, SHADOWED_SUN], source: LIT });

  it("writes the shadow's opacity, kernel scale and angle in its light's slot", () => {
    const { light } = shadowed();
    const values = ['shadow_opacity', 'soft_shadow_scale', 'softshadow_angle'].map(
      (member) => light(member)[1]
    );
    expect(values).toEqual([0.75, 3, 0.2]);
  });

  it('writes whether the splits blend', () => {
    expect(shadowed().light('blend_splits').slice(0, 2)).toEqual([false, true]);
  });

  it('writes the fade as negative view depths, as Godot compares it with vertex.z', () => {
    const { light } = shadowed();
    expect([light('fade_from')[1], light('fade_to')[1]]).toEqual([-80, -100]);
  });

  it('writes each split end and bias as one lane of its vector', () => {
    const { light } = shadowed();
    const lanes = ['shadow_split_offsets', 'shadow_bias', 'shadow_normal_bias'].map((member) =>
      (light(member)[1] as THREE.Vector4).toArray()
    );
    expect(lanes).toEqual([SHADOW.splitEnds, SHADOW.depthBiases, SHADOW.normalBiases]);
  });

  it("maps a view-space point where each split's matrix maps it, with Godot's depth 1 - t", () => {
    const { light, camera } = shadowed();
    const world = new THREE.Vector3(1, 2, -3);
    const view = world.clone().applyMatrix4(camera.matrixWorldInverse);
    const reads = [1, 2, 3, 4].map((split) => {
      const matrix = light(`shadow_matrix${split}`)[1] as THREE.Matrix4;
      return view
        .clone()
        .applyMatrix4(matrix)
        .toArray()
        .map((lane) => +lane.toFixed(6));
    });
    const expected = [0, 1, 2, 3].map((split) => {
      const stored = world.clone().applyMatrix4(splitMatrix(split));
      stored.z = 1 - stored.z;
      return stored.toArray().map((lane) => +lane.toFixed(6));
    });
    expect(reads).toEqual(expected);
  });

  it('writes the transmittance bias, depth range and range start as one lane of each split', () => {
    const { light } = shadowed();
    const lanes = ['shadow_transmittance_bias', 'shadow_z_range', 'shadow_range_begin'].map((member) =>
      (light(member)[1] as THREE.Vector4).toArray()
    );
    expect(lanes).toEqual([SHADOW.transmittanceBiases, SHADOW.zRanges, SHADOW.rangeBegins]);
  });

  it("writes each split's atlas UV per world unit, the length of its matrix's first two rows", () => {
    const { light } = shadowed();
    const scales = [1, 2, 3, 4].map((split) => (light(`uv_scale${split}`)[1] as THREE.Vector2).toArray());
    expect(scales).toEqual([0, 1, 2, 3].map(() => [0.5, 0.25]));
  });

  it("writes the texel size of Godot's default atlas when the scene gives no atlas", () => {
    const size = shadowed().value('directional_shadow_pixel_size') as THREE.Vector2;
    expect(size.toArray()).toEqual([1 / 4096, 1 / 4096]);
  });

  it('writes the texel size of the atlas the project sizes, here 1024 (renderer_scene_render_rd.cpp:1386-1390)', () => {
    const atlas = { depth: new THREE.DepthTexture(1024, 1024), colour: new THREE.Texture({ width: 1024 }) };
    const { value } = written({
      directionalLights: [SUN, SHADOWED_SUN],
      source: LIT,
      directionalShadowAtlas: atlas,
    });

    expect((value('directional_shadow_pixel_size') as THREE.Vector2).toArray()).toEqual([1 / 1024, 1 / 1024]);
  });

  it("writes Soft Low's PCF taps of the directional kernel", () => {
    const { spatial } = shadowed();
    const kernel = (
      spatial.uniforms.get('scene_data_block.data.directional_soft_shadow_kernel') as {
        array: THREE.Vector4[];
      }
    ).array;
    expect(kernel[0]!.toArray().map((lane) => +lane.toFixed(6))).toEqual([0.353553, 0, 0, 0]);
  });

  it("writes Soft Low's eight taps of the directional penumbra kernel", () => {
    const { spatial } = shadowed();
    const kernel = (
      spatial.uniforms.get('scene_data_block.data.directional_penumbra_shadow_kernel') as {
        array: THREE.Vector4[];
      }
    ).array;
    expect(kernel[0]!.toArray().map((lane) => +lane.toFixed(6))).toEqual([0.25, 0, 0, 0]);
  });
});

describe('the directional soft shadow specialisation', () => {
  const softBit = (lights: readonly DirectionalLight[]) =>
    (written({ directionalLights: lights, source: LIT }).specialisation('pso_sc_packed_0') as number) &
    (1 << 3);

  it('turns on use_directional_soft_shadows when a shadow of the render has an angle', () => {
    expect(softBit([SUN, SHADOWED_SUN])).toBe(1 << 3);
  });

  it('leaves it off when every shadow has angle 0, as the light pass writes it with none on', () => {
    expect(softBit([{ ...SUN, shadow: { ...SHADOW, softShadowAngle: 0 } }])).toBe(0);
  });

  it('leaves it off for a light with no shadow (edge case)', () => {
    expect(softBit([SUN])).toBe(0);
  });

  it('refuses a render that names no soft shadow, as the fog passed alone (error case)', () => {
    const spatial = transpileSpatial(UNSHADED);
    const fogAlone = DEPTH_FOG as unknown as Parameters<typeof specialiseSpatial>[1];

    expect(() => specialiseSpatial(spatial, fogAlone)).toThrow(
      'expected a render with drawsDirectionalSoftShadows'
    );
  });

  it('refuses a render that names no directional lights, which the light passes key on (error case)', () => {
    const spatial = transpileSpatial(UNSHADED);
    const noLights = { drawsDirectionalSoftShadows: false } as unknown as Parameters<
      typeof specialiseSpatial
    >[1];

    expect(() => specialiseSpatial(spatial, noLights)).toThrow('expected a render with directionalLights');
  });

  it('refuses a render that leaves out whether its scene holds a reflection probe, as a bound probe would show nothing (error case)', () => {
    const spatial = transpileSpatial(UNSHADED);
    const render = { drawsDirectionalSoftShadows: false, directionalLights: [] };

    // @ts-expect-error a render states whether its scene holds a visible reflection probe
    expect(() => specialiseSpatial(spatial, render)).toThrow('expected a render with holdsReflectionProbes');
  });

  it('names the fields of a refused render, not their values, as a texture would write its whole image (edge case)', () => {
    const spatial = transpileSpatial(UNSHADED);
    const volume = { toJSON: () => 'every voxel' };
    const render = { drawsDirectionalSoftShadows: false, directionalLights: [], volumetricFog: volume };

    // @ts-expect-error a render states whether its scene holds a visible reflection probe
    expect(() => specialiseSpatial(spatial, render)).toThrow(
      'expected a render with holdsReflectionProbes, got the fields drawsDirectionalSoftShadows, directionalLights, volumetricFog'
    );
  });

  it('names a refused render with no enumerable fields as an object with none (edge case)', () => {
    const spatial = transpileSpatial(UNSHADED);

    // @ts-expect-error a render states its directional soft shadows, lights and reflection probes
    expect(() => specialiseSpatial(spatial, {})).toThrow(
      'expected a render with drawsDirectionalSoftShadows, got an object with no enumerable fields'
    );
  });
});

describe('the shadow quality specialisation', () => {
  /** The six bits of `pso_sc_packed_0` from bit `shift` (`scene_forward_clustered_inc.glsl:109-123`). */
  const samples = (shift: number) => ((written().specialisation('pso_sc_packed_0') as number) >>> shift) & 63;

  it("takes Soft Low's four PCF taps for omni, spot and directional shadows", () => {
    expect([samples(8), samples(20)]).toEqual([4, 4]);
  });

  it("takes Soft Low's eight penumbra taps for omni, spot and directional shadows", () => {
    expect([samples(14), samples(26)]).toEqual([8, 8]);
  });

  it("packs each kind's taps from the project's quality: Soft Ultra omni and spot, Hard directional", () => {
    const quality = { ...GODOT_SHADER_QUALITY, positionalShadows: ULTRA, directionalShadows: HARD };
    const packed = written({ quality }).specialisation('pso_sc_packed_0') as number;

    expect([8, 14, 20, 26].map((shift) => (packed >>> shift) & 63)).toEqual([32, 32, 0, 4]);
  });

  it("packs Soft Low's taps for a quality that names no shadow rows, as a caller before them wrote it", () => {
    const quality = { decalsUseMipmaps: true, usesLightmapBicubicFilter: true, projectorsUseMipmaps: true };
    const packed = written({ quality }).specialisation('pso_sc_packed_0') as number;

    expect([8, 14, 20, 26].map((shift) => (packed >>> shift) & 63)).toEqual([4, 8, 4, 8]);
  });
});

describe('the soft shadow kernels', () => {
  /** The taps written to the block's 32 lanes of `member`. A lane past the kernel stays unwritten. */
  const kernel = (quality: ShaderQuality | undefined, member: string) => {
    const { spatial } = written({ source: LIT, ...(quality && { quality }) });
    const lanes = (spatial.uniforms.get(`scene_data_block.data.${member}`) as { array: THREE.Vector4[] })
      .array;
    return lanes.filter((tap) => tap !== undefined);
  };
  const ultra = { ...GODOT_SHADER_QUALITY, positionalShadows: ULTRA, directionalShadows: ULTRA };
  const hard = { ...GODOT_SHADER_QUALITY, positionalShadows: HARD, directionalShadows: HARD };

  it.each([
    'soft_shadow_kernel',
    'penumbra_shadow_kernel',
    'directional_soft_shadow_kernel',
    'directional_penumbra_shadow_kernel',
  ])("writes Soft Ultra's 32 taps of %s", (member) => {
    expect(kernel(ultra, member)).toHaveLength(32);
  });

  it("writes Soft Low's kernels with no project quality, the four PCF taps of omni and spot shadows", () => {
    expect(
      kernel(undefined, 'soft_shadow_kernel')[0]!
        .toArray()
        .map((lane) => +lane.toFixed(6))
    ).toEqual([0.353553, 0, 0, 0]);
  });

  it('writes no PCF tap for Hard, whose lookup takes one compared tap (edge case)', () => {
    expect([kernel(hard, 'soft_shadow_kernel'), kernel(hard, 'directional_soft_shadow_kernel')]).toEqual([
      [],
      [],
    ]);
  });

  const positionalUltra = { ...GODOT_SHADER_QUALITY, positionalShadows: ULTRA, directionalShadows: HARD };
  const directionalUltra = { ...GODOT_SHADER_QUALITY, positionalShadows: HARD, directionalShadows: ULTRA };

  it.each([
    ['soft_shadow_kernel', positionalUltra],
    ['penumbra_shadow_kernel', positionalUltra],
    ['directional_soft_shadow_kernel', directionalUltra],
    ['directional_penumbra_shadow_kernel', directionalUltra],
  ])("writes %s from its own setting's row, Soft Ultra beside the other's Hard", (member, quality) => {
    expect(kernel(quality, member)).toHaveLength(32);
  });

  it.each(['soft_shadow_kernel', 'directional_soft_shadow_kernel'])(
    "writes Soft Low's four taps of %s for a quality that names no shadow rows (edge case)",
    (member) => {
      const quality = { decalsUseMipmaps: true, usesLightmapBicubicFilter: true, projectorsUseMipmaps: true };
      expect(kernel(quality, member)).toHaveLength(4);
    }
  );

  it('writes the same kernel to every draw of a quality, so no frame builds one (edge case)', () => {
    expect(kernel(ultra, 'soft_shadow_kernel')[31]).toBe(kernel(ultra, 'soft_shadow_kernel')[31]);
  });
});

describe('the directional shadow atlas', () => {
  it("gives the atlas to the template's compared reads of directional_shadow_atlas", () => {
    const atlas = {
      depth: new THREE.DepthTexture(4096, 4096),
      colour: new THREE.Texture(),
    };
    const { spatial } = written({ source: LIT, directionalShadowAtlas: atlas });
    expect(comparedTextureOf(spatial.textures.get('directional_shadow_atlas')!).value).toBe(atlas.depth);
  });

  it('gives the compared reads a depth of one texel while no light has a shadow (edge case)', () => {
    const { spatial } = written({ source: LIT });
    const depth = comparedTextureOf(spatial.textures.get('directional_shadow_atlas')!)
      .value as THREE.DepthTexture;
    expect([depth.isDepthTexture, depth.image.width, depth.image.height]).toEqual([true, 1, 1]);
  });
});

describe('the scene of a shadow draw', () => {
  const SUN: ShadowCast = { atlasColour: 'bytes', paraboloidSide: 0, usesPancake: true };
  const flagsOf = (shadowCast?: ShadowCast) => written({ shadowCast }).value('flags') as number;

  it('marks the shadow pass, and the pancake for a light that flattens its near casters', () => {
    expect(flagsOf(SUN) & SceneDataFlag.IN_SHADOW_PASS).toBe(SceneDataFlag.IN_SHADOW_PASS);
    expect(flagsOf(SUN) & SceneDataFlag.USE_PANCAKE_SHADOWS).toBe(SceneDataFlag.USE_PANCAKE_SHADOWS);
    expect(flagsOf({ ...SUN, usesPancake: false }) & SceneDataFlag.USE_PANCAKE_SHADOWS).toBe(0);
  });

  it('marks neither outside a shadow pass', () => {
    expect(flagsOf() & (SceneDataFlag.IN_SHADOW_PASS | SceneDataFlag.USE_PANCAKE_SHADOWS)).toBe(0);
  });

  it("cuts alpha at the shadow pass's threshold, and at the prepass's outside it", () => {
    expect(written({ shadowCast: SUN }).value('opaque_prepass_threshold')).toBeCloseTo(0.1, 6);
    expect(written().value('opaque_prepass_threshold')).toBeCloseTo(0.99, 6);
  });

  it("sizes the viewport to the caster's shadow rectangle, and the screen to the atlas", () => {
    const { value } = written({ shadowCast: SUN, shadowViewport: new THREE.Vector2(32, 16) });
    expect((value('viewport_size') as THREE.Vector2).toArray()).toEqual([32, 16]);
    expect((value('screen_pixel_size') as THREE.Vector2).toArray()).toEqual([1 / 128, 1 / 64]);
  });

  it("sizes the screen to the shadow draw's framebuffer where the scene names one", () => {
    const { value } = written({ shadowCast: SUN, shadowScreen: new THREE.Vector2(4096, 2048) });
    expect((value('screen_pixel_size') as THREE.Vector2).toArray()).toEqual([1 / 4096, 1 / 2048]);
  });

  it("keeps the main camera's transform in a shadow draw, as a billboard caster reads it", () => {
    const mainCamera = new THREE.PerspectiveCamera();
    mainCamera.position.set(4, 5, 6);
    mainCamera.updateMatrixWorld();
    const { value } = written({ shadowCast: SUN, mainCamera });
    expect((value('main_cam_inv_view_matrix') as THREE.Matrix4).toArray()).toEqual(
      mainCamera.matrixWorld.toArray()
    );
    const first = value('main_cam_inv_view_matrix') as THREE.Matrix4;
    const draw = () => written({ shadowCast: SUN, mainCamera }).value('main_cam_inv_view_matrix');
    expect(draw()).toBe(first);
    mainCamera.matrixWorld.elements[12] = -8;
    expect(draw()).toEqual(mainCamera.matrixWorld);
    expect(first.elements[12]).toBe(4);
  });

  it('writes the paraboloid side, 0 outside a paraboloid', () => {
    expect(written({ shadowCast: { ...SUN, paraboloidSide: -1 } }).value('dual_paraboloid_side')).toBe(-1);
    expect(written({ shadowCast: SUN }).value('dual_paraboloid_side')).toBe(0);
  });

  it("projects a paraboloid with Godot's identity camera, y flipped and depth reversed", () => {
    const { value } = written({ shadowCast: { ...SUN, paraboloidSide: 1 } });
    const point = new THREE.Vector4(0.25, 0.5, 0.5, 1).applyMatrix4(
      value('projection_matrix') as THREE.Matrix4
    );
    expect(point.toArray()).toEqual([0.25, -0.5, 0.25, 1]);
  });
});

describe('the MultiMesh rows of a transpiled spatial shader', () => {
  const COLOURED: MultiMeshFormat = { is2D: false, usesColors: true, usesCustomData: false };
  const ROWS = new Uint32Array(
    new Float32Array([1, 0, 0, 4, 0, 1, 0, 5, 0, 0, 1, 6, 0.5, 0.5, 0.5, 1]).buffer
  );
  const VERTEX_COLOUR = 'shader_type spatial;\nvoid fragment() {\n\tALBEDO = COLOR.rgb;\n}\n';

  it('folds the format into the MultiMesh bits of sc_packed_1', () => {
    const spatial = transpileSpatial(VERTEX_COLOUR, { multiMesh: COLOURED });
    expect(spatial.specialisations.get('pso_sc_packed_1')!.value).toBe(0b101);
  });

  it("points the draw's transforms buffer at its MultiMesh's own rows", () => {
    const rows = rowTextureHolding(ROWS, undefined);
    const spatial = transpileSpatial(VERTEX_COLOUR, { multiMesh: COLOURED, multiMeshRows: () => rows });
    const transforms = spatial.buffers.get('transforms')!;
    const fetch = (transforms as unknown as { store: { node: TextureNode & { update(f: NodeFrame): void } } })
      .store.node;
    const object = new THREE.InstancedMesh(new THREE.BufferGeometry(), undefined, 1);
    fetch.update({ renderId: 1, object } as unknown as NodeFrame);
    expect(fetch.value).toBe(rows);
  });
});
