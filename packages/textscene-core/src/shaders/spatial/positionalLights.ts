import * as THREE from 'three';
import { CMP_EPSILON, degToRad } from '../../godot/math/math.js';
import { compatibilityDepthCorrection } from '../../godot/math/projection.js';
import { SOFT_LOW_QUALITY_RADIUS } from '../../godot/rendering/lights/softShadowScale.js';
import { ClusterElement, WIDE_SPOT_ANGLE_THRESHOLD_DEG } from '../../godot/rendering/clusterElement.js';
import type { ClusterBox } from './cluster/cluster.js';
import type { PairedLights } from './packedSpecialisation.js';
import { LIGHT_DATA_WORDS } from '../../godot/rendering/lightData.js';
import { areaLightBounds } from '../../godot/rendering/lights/areaLightShadow.js';

/** An omni or spot light's shadow in its slot of the positional shadow atlas. */
export interface PositionalShadow {
  /** `shadow_opacity`, faded by distance as the light's energy is. */
  readonly opacity: number;
  /** `shadow_normal_bias`, in ten texels of the slot. */
  readonly normalBias: number;
  /** `shadow_bias`. */
  readonly bias: number;
  readonly transmittanceBias: number;
  /** `shadow_blur`. */
  readonly blur: number;
  /** The slot in units of the atlas: corner in x and y, size in z and w. */
  readonly atlasRect: THREE.Vector4;
  /** The slot's side in texels. */
  readonly slotTexels: number;
  /** The space the shadow was drawn in: the light's pose, without its scale. */
  readonly lightToWorld: THREE.Matrix4;
  /** An omni light's step from its first paraboloid's slot to its second's, in slots. */
  readonly paraboloidStep?: readonly [number, number];
  /** A spot light's shadow camera projection, OpenGL style. */
  readonly projection?: THREE.Matrix4;
}

/** An area light's texture in the area light atlas (4.7.2 `light_storage.cpp:1132-1141`). */
export interface AreaLightTexture {
  /** The corner in x and y and the size in z and w, in units of the atlas. */
  readonly rect: THREE.Vector4;
  /** The highest mip the shader reads. */
  readonly maxMipmap: number;
}

/** An AreaLight3D's rectangle, which lights the side its -Z faces. */
export interface AreaLightShape {
  /** `area_size`: the width along the light's X and the height along its Y. */
  readonly size: THREE.Vector2;
  /** Nothing for a light without an `area_texture`. */
  readonly texture?: AreaLightTexture;
}

/** An OmniLight3D, a SpotLight3D or an AreaLight3D as its row reads it (`light_storage.cpp:779-1040`). */
export interface PositionalLight {
  readonly isSpot: boolean;
  /** Nothing for an omni or a spot light. */
  readonly area?: AreaLightShape;
  /** Light space to world space: the light shines down its -Z. */
  readonly transform: THREE.Matrix4;
  /** `light_energy` times the render's exposure and the distance fade, negative for a negative light. */
  readonly energy: number;
  /** `light_color`, linear. */
  readonly color: THREE.Color;
  readonly range: number;
  readonly attenuation: number;
  /** `spot_angle` in degrees. */
  readonly spotAngle: number;
  /** `spot_angle_attenuation`. */
  readonly spotAttenuation: number;
  /** `light_size`. */
  readonly size: number;
  readonly specular: number;
  readonly cullMask: number;
  readonly bakeMode: number;
  readonly volumetricFogEnergy: number;
  /** Nothing for a light without a slot in this render. */
  readonly shadow?: PositionalShadow;
  /** The projector texture in the sRGB decal atlas, nothing for none. */
  readonly projectorRect?: THREE.Vector4;
}

/** The omni, spot and area rows, each nearest the camera first (`light_storage.cpp:818-826`). */
export interface PositionalLightWords {
  readonly omni: Uint32Array;
  readonly spot: Uint32Array;
  readonly area: Uint32Array;
  /** Each light's cluster box, its index within its type that of its row. */
  readonly boxes: readonly ClusterBox[];
}

const sortOrigin = new THREE.Vector3();
const leftOrigin = new THREE.Vector3();
const rightOrigin = new THREE.Vector3();
/** A light with an area, as `splitByKind` sorts it. */
type AreaLight = PositionalLight & { area: AreaLightShape };

const omniLights: PositionalLight[] = [];
const spotLights: PositionalLight[] = [];
const areaLights: AreaLight[] = [];

/**
 * The light buffers of `lights` seen from a camera at `cameraWorld`.
 * @perFrame
 */
export function positionalLightWords(
  lights: readonly PositionalLight[],
  cameraWorld: THREE.Matrix4
): PositionalLightWords {
  sortOrigin.setFromMatrixPosition(cameraWorld);
  splitByKind(lights);
  omniLights.sort(compareByDistance);
  spotLights.sort(compareByDistance);
  areaLights.sort(compareByDistance);
  const boxes: ClusterBox[] = [];
  for (let index = 0; index < omniLights.length; index++)
    boxes.push(lightClusterBox(omniLights[index]!, cameraWorld));
  for (let index = 0; index < spotLights.length; index++)
    boxes.push(lightClusterBox(spotLights[index]!, cameraWorld));
  for (let index = 0; index < areaLights.length; index++) boxes.push(areaClusterBox(areaLights[index]!));
  return {
    omni: lightRows(omniLights, cameraWorld),
    spot: lightRows(spotLights, cameraWorld),
    area: lightRows(areaLights, cameraWorld),
    boxes,
  };
}

/** @perFrame */
function splitByKind(lights: readonly PositionalLight[]): void {
  let omniCount = 0;
  let spotCount = 0;
  let areaCount = 0;
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    if (light.area) areaLights[areaCount++] = light as AreaLight;
    else if (light.isSpot) spotLights[spotCount++] = light;
    else omniLights[omniCount++] = light;
  }
  popTo(omniLights, omniCount);
  popTo(spotLights, spotCount);
  popTo(areaLights, areaCount);
}

/**
 * Pops, not `length =`: V8 frees the storage of a length well under it. Not `truncate` (ADR-0072).
 * @perFrame
 */
function popTo(list: PositionalLight[], length: number): void {
  while (list.length > length) list.pop();
}

/** @perFrame */
function compareByDistance(left: PositionalLight, right: PositionalLight): number {
  const leftDistance = sortOrigin.distanceTo(leftOrigin.setFromMatrixPosition(left.transform));
  return leftDistance - sortOrigin.distanceTo(rightOrigin.setFromMatrixPosition(right.transform));
}

/** The light's position in world space. */
function lightOrigin(light: PositionalLight): THREE.Vector3 {
  return new THREE.Vector3().setFromMatrixPosition(light.transform);
}

/** @perFrame */
function lightRows(lights: readonly PositionalLight[], cameraWorld: THREE.Matrix4): Uint32Array {
  const words = new Uint32Array(lights.length * LIGHT_DATA_WORDS);
  const floats = new Float32Array(words.buffer);
  const view = cameraWorld.clone().invert();
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    const row = new LightRow(words, floats, index * LIGHT_DATA_WORDS);
    row.writeLight(light, view);
    if (light.shadow) row.writeShadow(light, light.shadow, cameraWorld);
    if (light.projectorRect) row.writeProjector(light.isSpot, light.projectorRect);
    if (light.area) row.writeArea(light, light.area, view);
  }
  return words;
}

/** Each member's first word in a row of 4.7.2's `LightData` (4.7.2 `light_data_inc.glsl:5-34`). */
const ROW = {
  position: 0,
  invRadius: 3,
  direction: 4,
  size: 7,
  color: 8,
  attenuation: 11,
  areaWidth: 12,
  coneAttenuation: 15,
  areaHeight: 16,
  coneAngle: 19,
  specularAmount: 20,
  shadowOpacity: 21,
  atlasRect: 24,
  shadowMatrix: 28,
  shadowBias: 44,
  shadowNormalBias: 45,
  transmittanceBias: 46,
  softShadowSize: 47,
  softShadowScale: 48,
  mask: 49,
  volumetricFogEnergy: 50,
  bakeMode: 51,
  projectorRect: 52,
} as const;

/** `Projection::set_light_bias` (`projection.cpp:809-828`), by columns. */
const LIGHT_BIAS = new THREE.Matrix4().fromArray([
  0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1,
]);

/** `set_depth_correction(false, true, false)` (`light_storage.cpp:1008-1009`). */
const REVERSED_DEPTH = new THREE.Matrix4().fromArray(compatibilityDepthCorrection(false));

/** One light's row of a buffer, written as `update_light_buffers` fills it. */
class LightRow {
  /** `floats` views the buffer of `words`. */
  constructor(
    private readonly words: Uint32Array,
    private readonly floats: Float32Array,
    private readonly at: number
  ) {}

  writeLight(light: PositionalLight, view: THREE.Matrix4): void {
    const { at, floats, words } = this;
    const radius = Math.max(0.001, light.range);
    const position = lightOrigin(light).applyMatrix4(view);
    const direction = new THREE.Vector3(0, 0, -1)
      .transformDirection(light.transform)
      .transformDirection(view);
    // Without physical light units, the energy takes PI (`light_storage.cpp:865-885`).
    const energy = light.energy * Math.PI;
    const { r, g, b } = light.color;
    floats.set([position.x, position.y, position.z, 1 / radius], at + ROW.position);
    floats.set([direction.x, direction.y, direction.z, light.size], at + ROW.direction);
    floats.set([r * energy, g * energy, b * energy, light.attenuation], at + ROW.color);
    floats[at + ROW.coneAttenuation] = 1 / light.spotAttenuation;
    floats[at + ROW.coneAngle] = Math.cos(degToRad(light.spotAngle));
    floats[at + ROW.specularAmount] = light.specular * 2;
    words[at + ROW.mask] = light.cullMask >>> 0;
    floats[at + ROW.volumetricFogEnergy] = light.volumetricFogEnergy;
    words[at + ROW.bakeMode] = light.bakeMode;
  }

  /** 4.7.2 `light_storage.cpp:1081-1100, 1132-1141`. The energy already holds the normalisation. */
  writeArea(light: PositionalLight, area: AreaLightShape, view: THREE.Matrix4): void {
    const { at, floats } = this;
    const toView = new THREE.Matrix4().multiplyMatrices(view, light.transform);
    const width = new THREE.Vector3(1, 0, 0).transformDirection(toView).multiplyScalar(area.size.x);
    const height = new THREE.Vector3(0, 1, 0).transformDirection(toView).multiplyScalar(area.size.y);
    floats.set([width.x, width.y, width.z], at + ROW.areaWidth);
    floats.set([height.x, height.y, height.z], at + ROW.areaHeight);
    floats[at + ROW.coneAttenuation] = 1 / (Math.max(0.001, light.range) + area.size.length() / 2);
    if (!area.texture) return;
    const { rect, maxMipmap } = area.texture;
    floats.set([rect.x, rect.y, rect.z, rect.w], at + ROW.projectorRect);
    floats[at + ROW.coneAngle] = maxMipmap;
  }

  /** `light_storage.cpp:966-1036`. */
  writeShadow(light: PositionalLight, shadow: PositionalShadow, cameraWorld: THREE.Matrix4): void {
    const { at, floats } = this;
    const { atlasRect } = shadow;
    floats[at + ROW.shadowOpacity] = shadow.opacity;
    floats[at + ROW.shadowNormalBias] = (shadow.normalBias * 10) / shadow.slotTexels;
    floats[at + ROW.transmittanceBias] = shadow.transmittanceBias;
    floats.set([atlasRect.x, atlasRect.y, atlasRect.z, atlasRect.w], at + ROW.atlasRect);
    const toLight = shadow.lightToWorld.clone().invert().multiply(cameraWorld);
    // PCSS only with a blur: a size without one costs the search and draws the same.
    const searches = light.size > 0 && shadow.blur > 0;
    const scale = searches ? shadow.blur : shadow.blur * SOFT_LOW_QUALITY_RADIUS;
    floats[at + ROW.softShadowScale] = scale;
    if (light.isSpot) {
      const projection = shadow.projection ?? new THREE.Matrix4();
      const matrix = LIGHT_BIAS.clone().multiply(REVERSED_DEPTH).multiply(projection).multiply(toLight);
      floats.set(matrix.elements, at + ROW.shadowMatrix);
      floats[at + ROW.shadowBias] = (shadow.bias / 100) * scale;
      floats[at + ROW.softShadowSize] = searches ? spotPenumbra(light, atlasRect.z) : 0;
      return;
    }
    floats.set(toLight.elements, at + ROW.shadowMatrix);
    floats[at + ROW.shadowBias] = shadow.bias;
    floats[at + ROW.softShadowSize] = searches ? light.size : 0;
    // An area light's one paraboloid keeps its direction (4.7.2 `light_storage.cpp:1197-1199`).
    if (light.area) return;
    const [stepX, stepY] = shadow.paraboloidStep ?? [0, 0];
    floats[at + ROW.direction] = stepX * atlasRect.z;
    floats[at + ROW.direction + 1] = stepY * atlasRect.w;
  }

  /** `light_storage.cpp:940-958`: a spot's is flipped as its shadow is, an omni's split in two. */
  writeProjector(isSpot: boolean, rect: THREE.Vector4): void {
    const values = isSpot
      ? [rect.x, rect.y + rect.w, rect.z, -rect.w]
      : [rect.x, rect.y, rect.z, rect.w * 0.5];
    this.floats.set(values, this.at + ROW.projectorRect);
  }
}

/** The light's half size over its range, over the slope of its cone, in units of the atlas. */
function spotPenumbra(light: PositionalLight, slotWidth: number): number {
  const slope = Math.tan(degToRad(light.spotAngle));
  return ((light.size * 0.5) / Math.max(0.001, light.range) / slope) * slotWidth;
}

/** `add_light`'s sphere or cone, and the box around it (`cluster_builder_rd.h:245-343`). */
function lightClusterBox(light: PositionalLight, cameraWorld: THREE.Matrix4): ClusterBox {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  light.transform.decompose(position, rotation, scale);
  const radius = Math.max(0.001, light.range) * ((scale.x + scale.y + scale.z) / 3);
  if (!light.isSpot || light.spotAngle > WIDE_SPOT_ANGLE_THRESHOLD_DEG) {
    cameraWorld.decompose(new THREE.Vector3(), rotation, scale);
    return {
      type: light.isSpot ? ClusterElement.SPOT_LIGHT : ClusterElement.OMNI_LIGHT,
      transform: new THREE.Matrix4().compose(position, rotation, UNIT_SCALE),
      halfSize: new THREE.Vector3(radius, radius, radius),
      shape: 'sphere',
    };
  }
  const coneRadius = Math.tan(degToRad(light.spotAngle)) * radius;
  return {
    type: ClusterElement.SPOT_LIGHT,
    transform: new THREE.Matrix4()
      .compose(position, rotation, UNIT_SCALE)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -radius / 2)),
    halfSize: new THREE.Vector3(coneRadius, coneRadius, radius / 2),
    shape: 'cone',
  };
}

const UNIT_SCALE: Readonly<THREE.Vector3> = new THREE.Vector3(1, 1, 1);

/** `add_light`'s area box, which ignores the light's scale (4.7.2 `cluster_builder_rd.h:335-367`). */
function areaClusterBox(light: AreaLight): ClusterBox {
  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  light.transform.decompose(position, rotation, scale);
  const radius = Math.max(0.001, light.range) * ((scale.x + scale.y + scale.z) / 3);
  const { size } = light.area;
  return {
    type: ClusterElement.AREA_LIGHT,
    transform: new THREE.Matrix4()
      .compose(position, rotation, UNIT_SCALE)
      .multiply(new THREE.Matrix4().makeTranslation(0, 0, -radius / 2)),
    halfSize: new THREE.Vector3(size.x / 2 + radius, size.y / 2 + radius, radius / 2),
  };
}

/**
 * The light's box in its own space (`light_storage.cpp:428-455`, 4.7.2 `:529-534`).
 * @perFrame
 */
function lightBox(light: PositionalLight): THREE.Box3 {
  const range = light.range;
  if (light.area) {
    const { min, max } = areaLightBounds(range, light.area.size);
    return new THREE.Box3(new THREE.Vector3().fromArray(min), new THREE.Vector3().fromArray(max));
  }
  const angle = degToRad(light.spotAngle);
  // A spot wider than 90 degrees casts backwards as well.
  if (!light.isSpot || angle > Math.PI / 2)
    return new THREE.Box3(new THREE.Vector3(-range, -range, -range), new THREE.Vector3(range, range, range));
  const side = Math.sin(angle) * range;
  return new THREE.Box3(new THREE.Vector3(-side, -side, -range), new THREE.Vector3(side, side, 0));
}

/**
 * Whether an instance on `layers` inside `box` pairs with `light` (`renderer_scene_cull.cpp:166-185`).
 * @perFrame
 */
function pairsWithLight(light: PositionalLight, box: THREE.Box3, layers: number): boolean {
  if (!(light.cullMask & layers)) return false;
  return lightBox(light).applyMatrix4(light.transform).intersectsBox(box);
}

/**
 * Whether a light paired in `box` on `layers` has a size or a projector (`renderer_scene_cull.cpp:1786`).
 * @perFrame
 */
export function pairedLightsOf(
  lights: readonly PositionalLight[],
  box: THREE.Box3,
  layers: number
): PairedLights {
  let hasSoftShadows = false;
  let hasProjector = false;
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    if (!pairsWithLight(light, box, layers)) continue;
    hasSoftShadows ||= light.size > CMP_EPSILON;
    hasProjector ||= light.projectorRect !== undefined;
    if (hasSoftShadows && hasProjector) break;
  }
  return { hasSoftShadows, hasProjector };
}
