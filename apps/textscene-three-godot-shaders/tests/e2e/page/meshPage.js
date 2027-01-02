import * as THREE from 'three';
import { glslFn } from 'three/tsl';
import {
  bakeSkyRadiance,
  baseMaterialSurface,
  beforeEachDraw,
  castGodotShadows,
  directionalShadowAtlasColour,
  directionalShadowAtlasDepth,
  fitGodotShadows,
  positionalShadowAtlasColour,
  positionalShadowAtlasDepth,
  sceneOfDraw,
  ViewportShadowAtlas,
  VIEWPORT_POSITIONAL_SHADOW_ATLAS,
  createBackBuffers,
  createDepthPrepass,
  CLEAR_COLOR_SKY_SHADER,
  disposeSky,
  FOG_MATERIAL_SHADER,
  emulatedPointGeometry,
  environmentToneMap,
  followWithAddedPasses,
  hasDirectionalSoftShadowAngle,
  InstanceUniforms,
  pairedLightsOf,
  setInstanceUniforms,
  SkyResolutionPasses,
  specialiseSpatial,
  textToVariant,
  volumetricFogDetailSpread,
  VolumetricFogProcess,
  ToneMapper,
  transpileFog,
  transpileSky,
  transpileSpatial,
  withGodotAttributes,
  writeSkyBindings,
  writeSpatialBindings,
} from '@textscene/three-godot-shaders';
import { framePixels, toneMappedPixels } from './framePixels.js';
import { skyLight, skyOfMaterial } from './skyDraw.js';
import { displayRenderer, euler, godotCamera, lightAxis, linear, shaderTime } from './godotView.js';
import { withSceneGlobals } from './sceneGlobals.js';
import { shadowLights, shadowOf } from './shadowLights.js';

/** A fragment whose GLSL reads a name it never declares, which every driver refuses. */
const BROKEN_FRAGMENT = glslFn('vec4 brokenFragment() { return undeclared_in_glsl; }');

/** `rendering/environment/defaults/default_clear_color`. */
const GODOT_CLEAR_COLOR = linear([0.3, 0.3, 0.3]);

/** Godot's defaults of the Environment's fog properties (`scene/resources/environment.h:181-197`). */
const FOG_DEFAULTS = {
  fog_mode: 0,
  fog_light_color: [0.518, 0.553, 0.608],
  fog_light_energy: 1,
  fog_sun_scatter: 0,
  fog_density: 0.01,
  fog_height: 0,
  fog_height_density: 0,
  fog_aerial_perspective: 0,
  fog_sky_affect: 1,
  fog_depth_curve: 1,
  fog_depth_begin: 10,
  fog_depth_end: 100,
};

/** Godot's defaults of the Environment's volumetric fog (`scene/resources/environment.h:203-214`). */
const VOLUMETRIC_FOG_DEFAULTS = {
  volumetric_fog_density: 0.05,
  volumetric_fog_albedo: [1, 1, 1],
  volumetric_fog_emission: [0, 0, 0],
  volumetric_fog_emission_energy: 1,
  volumetric_fog_anisotropy: 0.2,
  volumetric_fog_length: 64,
  volumetric_fog_detail_spread: 2,
  volumetric_fog_ambient_inject: 0,
  volumetric_fog_sky_affect: 1,
  volumetric_fog_temporal_reprojection_enabled: true,
  volumetric_fog_temporal_reprojection_amount: 0.9,
};

/** A value as `str_to_var` reads the text of a bool, a number or a Color. */
function godotValue(text) {
  if (text === 'true' || text === 'false') return text === 'true';
  const color = /^Color\(([^)]*)\)$/.exec(text);
  return color ? color[1].split(',').map(Number) : Number(text);
}

/** The Environment's volumetric fog from a scene's Godot `volumetric_fog_*` properties, or nothing. */
function volumetricEnvironment(properties) {
  if (!properties) return undefined;
  const fog = { ...VOLUMETRIC_FOG_DEFAULTS };
  for (const [property, text] of Object.entries(properties)) fog[property] = godotValue(text);
  return {
    density: fog.volumetric_fog_density,
    albedo: linear(fog.volumetric_fog_albedo),
    emission: linear(fog.volumetric_fog_emission),
    emissionEnergy: fog.volumetric_fog_emission_energy,
    anisotropy: fog.volumetric_fog_anisotropy,
    length: fog.volumetric_fog_length,
    detailSpread: volumetricFogDetailSpread(fog.volumetric_fog_detail_spread),
    // `ambient_light_energy` is 1 and `ambient_light_color` black by default.
    ambientInject: fog.volumetric_fog_ambient_inject,
    ambientColor: new THREE.Color(0, 0, 0),
    skyContribution: 1,
    skyAffect: fog.volumetric_fog_sky_affect,
    temporalReprojection: fog.volumetric_fog_temporal_reprojection_enabled,
    temporalReprojectionAmount: fog.volumetric_fog_temporal_reprojection_amount,
  };
}

/** Each FogVolume of `entries`, its FogMaterial's properties or its own fog shader. */
function fogVolumes(entries = []) {
  return entries.map(({ shape, size, position, material, source }) => {
    const fog = transpileFog(source ?? FOG_MATERIAL_SHADER);
    for (const [name, text] of Object.entries(material?.properties ?? {}))
      fog.parameters.get(name)?.set(textToVariant(text));
    const matrixWorld = new THREE.Matrix4().makeTranslation(position[0], position[1], position[2]);
    return { fog, shape, size: new THREE.Vector3(...size), matrixWorld };
  });
}

/** The density `set_fog_mode` sets as `mode` turns into `next` (`environment.cpp:778-783`). */
const fogModeDensity = (mode, next) => (mode !== next && next === 0 ? 0.01 : 1);

/** The environment's fog from a scene's Godot `fog_*` properties, or nothing when it has none. */
function environmentFog(properties) {
  if (!properties) return undefined;
  const fog = { ...FOG_DEFAULTS };
  // In the order `world_of` sets them: a density before `fog_mode` gives way to its reset.
  for (const [property, value] of Object.entries(properties)) {
    if (property === 'fog_mode') fog.fog_density = fogModeDensity(fog.fog_mode, value);
    fog[property] = value;
  }
  return {
    lightColor: linear(fog.fog_light_color),
    lightEnergy: fog.fog_light_energy,
    mode: fog.fog_mode,
    density: fog.fog_density,
    height: fog.fog_height,
    heightDensity: fog.fog_height_density,
    depthCurve: fog.fog_depth_curve,
    depthBegin: fog.fog_depth_begin,
    depthEnd: fog.fog_depth_end,
    sunScatter: fog.fog_sun_scatter,
    skyAffect: fog.fog_sky_affect,
    aerialPerspective: fog.fog_aerial_perspective,
  };
}

/** `Environment()`'s tone map defaults (`scene/resources/environment.h:115-119`). */
const TONEMAP_DEFAULTS = {
  tonemap_mode: ToneMapper.LINEAR,
  tonemap_exposure: 1,
  tonemap_white: 1,
  tonemap_agx_white: 16.29,
  tonemap_agx_contrast: 1.25,
};

/** The post process's tone map for a scene's Godot `tonemap_*` properties (`environment.cpp:253`). */
function environmentToneMapOf(properties) {
  const tonemap = { ...TONEMAP_DEFAULTS, ...properties };
  const mode = tonemap.tonemap_mode;
  return environmentToneMap({
    mode,
    exposure: tonemap.tonemap_exposure,
    white: mode === ToneMapper.AGX ? tonemap.tonemap_agx_white : tonemap.tonemap_white,
    agxContrast: tonemap.tonemap_agx_contrast,
  });
}

/** `DirectionalLight3D()`'s defaults (`scene/3d/light_3d.cpp:468-491, 600-608`). */
const SUN_DEFAULTS = {
  light_energy: 1,
  light_color: [1, 1, 1],
  light_specular: 1,
  light_angular_distance: 0,
  light_negative: false,
  light_cull_mask: 0xffffffff,
  light_bake_mode: 2,
  light_volumetric_fog_energy: 1,
  sky_mode: 0,
};

/** `DirectionalLight3D.SKY_MODE_LIGHT_ONLY`, a light the sky skips (`sky.cpp:1069`). */
const LIGHT_ONLY = 1;

/** `DirectionalLight3D.SKY_MODE_SKY_ONLY`, a light Godot's light buffer skips (`light_storage.cpp:631`). */
const SKY_ONLY = 2;

/** Each sun of a scene with Godot's defaults where it sets none, and its index among the lights. */
const sunsOf = (lights = []) =>
  lights
    .map(({ type, rotation, properties }, index) => ({
      type,
      rotation,
      index,
      ...SUN_DEFAULTS,
      ...properties,
    }))
    .filter(({ type }) => type === 'DirectionalLight3D');

/** `Light3D()`'s defaults of an omni or spot light (`scene/3d/light_3d.cpp:468-491`). */
const POSITIONAL_DEFAULTS = {
  light_energy: 1,
  light_color: [1, 1, 1],
  light_specular: 0.5,
  light_size: 0,
  light_negative: false,
  light_cull_mask: 0xffffffff,
  light_bake_mode: 2,
  light_volumetric_fog_energy: 1,
  omni_range: 5,
  omni_attenuation: 1,
  spot_range: 5,
  spot_attenuation: 1,
  spot_angle: 45,
  spot_angle_attenuation: 1,
};

/** The omni and spot lights of a scene, as the light buffer reads them. */
function positionalLights(lights = []) {
  return lights
    .map((light, index) => ({ ...light, index }))
    .filter(({ type }) => type === 'OmniLight3D' || type === 'SpotLight3D')
    .map(({ type, position, rotation, properties, index }) => {
      const light = { ...POSITIONAL_DEFAULTS, ...properties };
      const isSpot = type === 'SpotLight3D';
      return {
        index,
        isSpot,
        transform: new THREE.Matrix4().compose(
          new THREE.Vector3().fromArray(position),
          new THREE.Quaternion().setFromEuler(euler(rotation)),
          new THREE.Vector3(1, 1, 1)
        ),
        energy: light.light_negative ? -light.light_energy : light.light_energy,
        color: linear(light.light_color),
        range: isSpot ? light.spot_range : light.omni_range,
        attenuation: isSpot ? light.spot_attenuation : light.omni_attenuation,
        spotAngle: light.spot_angle,
        spotAttenuation: light.spot_angle_attenuation,
        size: light.light_size,
        specular: light.light_specular,
        cullMask: light.light_cull_mask,
        bakeMode: light.light_bake_mode,
        volumetricFogEnergy: light.light_volumetric_fog_energy,
      };
    });
}

/** The directional lights of a scene that the sky reads (`sky.cpp:1069-1097`). */
function skyLights(lights) {
  return sunsOf(lights)
    .filter((light) => light.sky_mode !== LIGHT_ONLY)
    .map((light) =>
      skyLight({
        rotation: light.rotation,
        energy: light.light_negative ? -light.light_energy : light.light_energy,
        color: light.light_color,
        size: light.light_angular_distance,
      })
    );
}

/** The directional lights of a scene that light surfaces, as the light buffer reads them. */
function directionalLights(lights) {
  return sunsOf(lights)
    .filter((light) => light.sky_mode !== SKY_ONLY)
    .map((light) => ({
      index: light.index,
      direction: lightAxis(light.rotation),
      energy: light.light_negative ? -light.light_energy : light.light_energy,
      color: linear(light.light_color),
      specular: light.light_specular,
      size: 1 - Math.cos(THREE.MathUtils.degToRad(light.light_angular_distance)),
      cullMask: light.light_cull_mask,
      bakeMode: light.light_bake_mode,
      volumetricFogEnergy: light.light_volumetric_fog_energy,
    }));
}

/** `rows` with the shadow each light's last shadow pass drew, found by the light's index. */
const withShadows = (rows, casting) =>
  rows.map((row) => {
    const shadow = shadowOf(casting, row.index);
    return shadow ? { ...row, shadow } : row;
  });

const hasShadow = (rows) => rows.some((row) => row.shadow);

/** The scene `values` draw, with each light's shadow and its atlas, read at each draw after the pass. */
function shadowedScene(values, casting) {
  const directionalLights = withShadows(values.directionalLights, casting);
  const positionalLights = withShadows(values.positionalLights, casting);
  // An atlas is bound only while a shadow draws into it, as an unheld atlas has no slot.
  return {
    ...values,
    directionalLights,
    positionalLights,
    ...(hasShadow(directionalLights) && {
      directionalShadowAtlas: {
        depth: directionalShadowAtlasDepth(),
        colour: directionalShadowAtlasColour(),
      },
    }),
    ...(hasShadow(positionalLights) && {
      positionalShadowAtlas: { depth: positionalShadowAtlasDepth(), colour: positionalShadowAtlasColour() },
    }),
  };
}

/** A WorldEnvironment's sky behind the scene, under `fog`, and on its surfaces, both sources Background. */
function environmentSky(spec, lights, camera, fog) {
  const baked = bakeSkyRadiance(displayRenderer, skyOfMaterial(spec.sky.material, 'octmap'), {
    lights,
    clock: { time: shaderTime(spec.clock) },
  });
  const background = skyOfMaterial(spec.sky.material, 'background');
  writeSkyBindings(background, { camera, time: shaderTime(spec.clock), brightness: 1, lights, fog });
  const passes = new SkyResolutionPasses(background);
  passes.draw(displayRenderer, camera, new THREE.Vector2(spec.width, spec.height));
  const sceneSky = {
    ...baked.radiance,
    worldToSky: new THREE.Matrix3(),
    energyMultiplier: 1,
    ambientContribution: 1,
    isAmbientSource: true,
    isReflected: true,
  };
  const dispose = () => {
    baked.dispose();
    passes.dispose();
    disposeSky(background);
  };
  return { sceneSky, background: background.mesh, dispose };
}

/** A fogged frame's clear colour sky, bound as it draws (`render_forward_clustered.cpp:2002-2004`). */
function clearColorSky(camera, fog, volumetricFog) {
  const background = transpileSky(CLEAR_COLOR_SKY_SHADER, { pass: 'background' });
  const clearColor = GODOT_CLEAR_COLOR;
  background.parameters
    .get('clear_color')
    .set(textToVariant(`Color(${clearColor.r}, ${clearColor.g}, ${clearColor.b}, 1)`));
  background.mesh.onBeforeRender = () =>
    writeSkyBindings(background, { camera, time: 0, brightness: 1, lights: [], fog, volumetricFog });
  return { background: background.mesh, dispose: () => disposeSky(background) };
}

/** Each corner of each triangle in three's order: three's front face winds the other way. */
const counterClockwiseCorner = (corner) => corner - (corner % 3) + [0, 2, 1][corner % 3];

/** Each of Godot's arrays a mesh may hold, by its three attribute and its lanes. */
const ARRAYS = [
  ['positions', 'position', 3],
  ['normals', 'normal', 3],
  ['tangents', 'tangent', 4],
  ['uvs', 'uv', 2],
  ['uv2s', 'uv1', 2],
  ['colors', 'color', 4],
  ['custom0s', 'custom0', 4],
  ['custom1s', 'custom1', 4],
  ['custom2s', 'custom2', 4],
  ['custom3s', 'custom3', 4],
  ['bones', 'skinIndex', 4],
  ['weights', 'skinWeight', 4],
];

/** Godot's arrays as three's geometry in Godot's vertex order, a triangle's index counter-clockwise. */
function geometryOf(mesh, primitive) {
  const geometry = new THREE.BufferGeometry();
  for (const [array, attribute, lanes] of ARRAYS) {
    const values = mesh[array];
    if (values) geometry.setAttribute(attribute, new THREE.Float32BufferAttribute(values.flat(), lanes));
  }
  const indices = mesh.indices ?? mesh.positions.map((_, corner) => corner);
  if (primitive === 'triangles')
    geometry.setIndex(indices.map((_, corner) => indices[counterClockwiseCorner(corner)]));
  return withGodotAttributes(geometry, primitive);
}

/** The three object that draws `geometry` as Godot draws its surface with `spatial`. */
function drawnObject(geometry, primitive, spatial) {
  if (spatial.pointDraw === 'emulated')
    return new THREE.Mesh(emulatedPointGeometry(geometry), spatial.material);
  if (spatial.pointDraw === 'native' || primitive === 'points')
    return new THREE.Points(geometry, spatial.material);
  if (primitive === 'lines') return new THREE.LineSegments(geometry, spatial.material);
  return new THREE.Mesh(geometry, spatial.material);
}

/** `VisualInstance3D.layers`' default, the render layer each mesh draws on. */
const DEFAULT_LAYERS = 1;

/** The world box of the meshes `spatial` draws, which the omni and spot lights pair with. */
function worldBoxOf(meshes, spatial) {
  const box = new THREE.Box3();
  for (const mesh of meshes)
    if (mesh.material === spatial.material) box.union(new THREE.Box3().setFromObject(mesh));
  return box;
}

/** `node` placed by a spec's position, rotation in degrees and scale. */
function placed(node, { position, rotation, scale }) {
  node.position.fromArray(position);
  node.rotation.copy(euler(rotation));
  node.scale.fromArray(scale);
  return node;
}

/** The key of a surface's shader: one transpile serves every object with the same key. */
const surfaceKey = ({ source, material }) => (material ? JSON.stringify(material) : source);

/** The shader text of an object: its own source, or the one Godot writes for its BaseMaterial3D. */
function surfaceOf({ source, material }) {
  if (!material) return { code: source, parameters: {} };
  return baseMaterialSurface(material.class, material.properties, {});
}

/** The transpiled shader of each object's surface, one per surface, so objects of one surface share it. */
function transpiledBySurface(objects, renderingMethod) {
  const transpiled = new Map();
  for (const object of objects) {
    const key = surfaceKey(object);
    if (transpiled.has(key)) continue;
    const { code, parameters } = surfaceOf(object);
    const spatial = transpileSpatial(code, { renderingMethod });
    for (const [name, value] of Object.entries(parameters)) spatial.parameters.get(name)?.set(value);
    transpiled.set(key, spatial);
  }
  return transpiled;
}

/** Each object of the scene, where an object without a surface of its own takes the scene's. */
const objectsOf = (spec) => [
  { object: spec.object, source: spec.source, material: spec.material },
  ...(spec.others ?? []).map((other) =>
    other.source || other.material ? other : { ...other, source: spec.source, material: spec.material }
  ),
];

/** The instance uniforms of `mesh`, a node of `spatial`'s material, with `values` as text. */
function instanceUniformsOf(mesh, spatial, values = {}) {
  const instance = new InstanceUniforms();
  for (const [name, text] of Object.entries(values)) instance.set(name, textToVariant(text));
  instance.materialsStart();
  instance.materialsAppend([...spatial.parameters.values()].map(({ declaration }) => declaration));
  instance.materialsFinish();
  setInstanceUniforms(mesh, instance);
  return instance;
}

/** The pixels of the meshes, `{ error }` for a refused text, or `{ faults }` for a refused program. */
function drawMesh(spec) {
  const objects = objectsOf(spec);
  const renderingMethod = spec.renderingMethod ?? 'forward_plus';
  let transpiled;
  try {
    transpiled = transpiledBySurface(objects, renderingMethod);
  } catch (error) {
    return { error: String(error.message ?? error) };
  }
  const { width, height } = spec;
  const camera = godotCamera(spec);
  const fog = environmentFog(spec.fog);
  const lights = directionalLights(spec.lights);
  const omniAndSpot = positionalLights(spec.lights);
  const sky = spec.sky ? environmentSky(spec, skyLights(spec.lights), camera, fog) : undefined;
  const drawsDirectionalSoftShadows = hasDirectionalSoftShadowAngle(lights);
  const backBuffers = createBackBuffers();
  const casting = shadowLights(spec.lights, renderingMethod);
  const environment = volumetricEnvironment(spec.volumetric);
  const volumes = fogVolumes(spec.volumes);
  const volumetricFog = environment ? new VolumetricFogProcess() : undefined;
  const values = {
    camera,
    width,
    height,
    time: shaderTime(spec.clock),
    // An Environment's `ambient_light_color` is black by default.
    ambientLight: sky ? new THREE.Color(0, 0, 0) : GODOT_CLEAR_COLOR,
    hasEnvironment: fog !== undefined || sky !== undefined || environment !== undefined,
    sky: sky?.sceneSky,
    emissiveExposure: 1,
    fog,
    volumetricFog: volumetricFog?.volume,
    directionalLights: lights,
    positionalLights: omniAndSpot,
    fitsClusterMasks: spec.fitsClusterMasks,
    backBuffers: backBuffers.textures,
  };
  const fogSky = environment && !sky ? clearColorSky(camera, fog, volumetricFog.volume) : undefined;
  const fogPass = volumetricFog?.createPass(() => ({
    scene: shadowedScene(values, casting),
    environment,
    volumes,
  }));
  for (const spatial of transpiled.values())
    beforeEachDraw(spatial, (drawn) =>
      writeSpatialBindings(spatial, sceneOfDraw(spatial, shadowedScene(values, casting), drawn))
    );
  const primitive = spec.primitive ?? 'triangles';
  const geometry = geometryOf(spec.mesh, primitive);
  const instances = [];
  const meshes = objects.map(({ object, ...surface }, order) => {
    const spatial = transpiled.get(surfaceKey(surface));
    const { material } = spatial;
    const mesh = placed(drawnObject(geometry, primitive, spatial), object);
    instances.push(instanceUniformsOf(mesh, spatial, object.instance));
    followWithAddedPasses(mesh, spatial);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    castGodotShadows(mesh);
    // The alpha pass sorts by depth, as Godot's does (`render_forward_clustered.cpp:955`).
    mesh.renderOrder = material.transparent ? 0 : order;
    return mesh;
  });
  const prepass = createDepthPrepass({
    renderingMethod,
    isEnabled: spec.depthPrepass,
  });
  const scene = new THREE.Scene();
  scene.add(
    spec.parent ? placed(new THREE.Group(), spec.parent).add(...meshes) : new THREE.Group().add(...meshes),
    prepass.first,
    prepass.last,
    backBuffers.first,
    backBuffers.last,
    ...(sky ? [sky.background] : []),
    ...(fogPass ? [fogPass] : []),
    ...(fogSky ? [fogSky.background] : []),
    ...[...casting.values()].flatMap((light) => (light.target ? [light, light.target] : [light]))
  );
  scene.updateMatrixWorld();
  // Each Godot scene renders in a SubViewport, whose atlas is its own (`viewport.h:305`).
  const atlas = new ViewportShadowAtlas(VIEWPORT_POSITIONAL_SHADOW_ATLAS);
  displayRenderer.shadowMap.enabled = casting.size > 0;
  fitGodotShadows(scene, camera, atlas, 0);
  for (const spatial of transpiled.values()) {
    const pairedLights = pairedLightsOf(omniAndSpot, worldBoxOf(meshes, spatial), DEFAULT_LAYERS);
    specialiseSpatial(spatial, {
      fog,
      volumetricFog: volumetricFog?.volume,
      drawsDirectionalSoftShadows,
      directionalLights: withShadows(lights, casting),
      holdsReflectionProbes: false,
      pairedLights,
    });
  }
  displayRenderer.setClearColor(GODOT_CLEAR_COLOR, 1);
  const faults = [];
  for (const spatial of transpiled.values())
    spatial.material.onTranslatorFault = (fault) => faults.push(fault);
  if (spec.breaksFragment)
    for (const spatial of transpiled.values()) spatial.material.fragmentNode = BROKEN_FRAGMENT();
  const pixels = spec.tonemap
    ? toneMappedPixels(displayRenderer, scene, camera, {
        width,
        height,
        toneMap: environmentToneMapOf(spec.tonemap),
        samples: spec.msaa ?? 0,
      })
    : framePixels(displayRenderer, scene, camera, {
        width,
        height,
        colorSpace: THREE.SRGBColorSpace,
        sharedDepth: spec.sharedDepth,
        samples: spec.msaa ?? 0,
      });
  for (const spatial of transpiled.values()) spatial.material.dispose();
  // Leaving the scene releases a sun's split shadow and its hold on the atlas (`splitSun.ts`).
  for (const light of casting.values()) light.removeFromParent().dispose();
  atlas.dispose();
  fogPass?.dispose();
  fogSky?.dispose();
  volumetricFog?.dispose();
  for (const { fog: volume } of volumes) volume.draw.mesh.material.dispose();
  for (const instance of instances) instance.free();
  sky?.dispose();
  prepass.dispose();
  backBuffers.dispose();
  for (const drawn of new Set([geometry, ...meshes.map((mesh) => mesh.geometry)])) drawn.dispose();
  if (faults.length > 0) return { faults: faults.map(({ name, message, log }) => ({ name, message, log })) };
  return { pixels: Array.from(pixels) };
}

globalThis.drawMesh = withSceneGlobals(drawMesh);
