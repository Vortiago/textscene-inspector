import * as THREE from 'three';
import { transformStoredBox } from '../pipeline/transformBox.js';
import { StatePerRender } from '../pipeline/statePerRender.js';
import { truncate } from '@textscene/utils/truncate';
import { CMP_EPSILON, degToRad, degToRadf } from '../../godot/math/math.js';
import { storedReal } from '../../godot/math/real.js';
import { compatibilityDepthCorrection } from '../../godot/math/projection.js';
import { ClusterElement, WIDE_SPOT_ANGLE_THRESHOLD_DEG } from '../../godot/rendering/clusterElement.js';
import type { ClusterBox } from './cluster/cluster.js';
import type { PairedLights } from './packedSpecialisation.js';
import {
  LIGHT_DATA_ROW as ROW,
  LIGHT_DATA_WORDS,
  type GLES3_LIGHT_DATA_ROW,
} from '../../godot/rendering/lightData.js';
import { areaLightBounds } from '../../godot/rendering/lights/areaLightShadow.js';
import { PairingBounds } from '../../godot/rendering/lights/objectLights.js';
import { LightBounds } from '../../godot/rendering/lights/lightBounds.js';
import {
  positionalLightBounds,
  positionalShadowNormalBias,
  positionalSoftShadowScale,
  searchesForBlockers,
  spotShadowDepthBias,
} from '../../godot/rendering/lights/positionalShadow.js';
import { DEFAULT_SHADOW_QUALITY } from '../../godot/rendering/lights/softShadowKernel.js';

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
  /** The radius of `positional_shadow/soft_shadow_filter_quality`, Soft Low's when left out. */
  readonly qualityRadius?: number;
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
  /** `light_energy` as stored, which Compatibility ranks lights by. The size of `energy` when left out. */
  readonly lightEnergy?: number;
  /** Its place when Compatibility pairs an object before them all. Last in the scene first when left out. */
  readonly pairingRank?: number;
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

// A host light getter can pack another view before this one has written the next row.
class LightView {
  readonly cameraView = new THREE.Matrix4();
  readonly cameraRotation = new THREE.Quaternion();
  readonly position = new THREE.Vector3();
  readonly rotation = new THREE.Quaternion();
  readonly scale = new THREE.Vector3();
  readonly offset = new THREE.Matrix4();
  readonly boxTransform = new THREE.Matrix4();
  readonly halfSize = new THREE.Vector3();
  readonly lightView = new THREE.Matrix4();
  readonly shadowMatrix = new THREE.Matrix4();
  readonly direction = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly centre = new THREE.Vector3();

  /** @perFrame */
  read(cameraWorld: THREE.Matrix4): void {
    cameraWorld.decompose(this.origin, this.cameraRotation, this.scale);
    this.cameraView.copy(cameraWorld).invert();
  }

  /** @perFrame */
  readonly compareByDistance = (left: PositionalLight, right: PositionalLight): number => {
    const distance = this.origin.distanceTo(this.centre.setFromMatrixPosition(left.transform));
    return distance - this.origin.distanceTo(this.centre.setFromMatrixPosition(right.transform));
  };
}

/** The omni, spot and area rows, each nearest the camera first (`light_storage.cpp:818-826`). */
export class PositionalLightWords {
  readonly omniLights: PositionalLight[] = [];
  readonly spotLights: PositionalLight[] = [];
  readonly areaLights: PositionalLight[] = [];
  private readonly view = new LightView();
  private readonly omniRows = new LightRows(this.view);
  private readonly spotRows = new LightRows(this.view);
  private readonly areaRows = new LightRows(this.view);
  readonly boxes: LightBox[] = [];
  coverageChanged = false;

  get omni(): Uint32Array {
    return this.omniRows.words;
  }

  get spot(): Uint32Array {
    return this.spotRows.words;
  }

  get area(): Uint32Array {
    return this.areaRows.words;
  }

  /** @perFrame */
  pack(lights: readonly PositionalLight[], cameraWorld: THREE.Matrix4): void {
    this.view.read(cameraWorld);
    const { omniLights, spotLights, areaLights } = this;
    splitByKind(lights, this);
    this.coverageChanged = this.boxes.length !== lights.length;
    this.omniRows.write(omniLights, cameraWorld, this, 0);
    this.spotRows.write(spotLights, cameraWorld, this, omniLights.length);
    this.areaRows.write(areaLights, cameraWorld, this, omniLights.length + spotLights.length);
    truncate(this.boxes, lights.length);
  }
}

/**
 * The light buffers of `lights` seen from a camera at `cameraWorld`.
 * @perFrame
 */
export function positionalLightWords(
  lights: readonly PositionalLight[],
  cameraWorld: THREE.Matrix4,
  target = new PositionalLightWords()
): PositionalLightWords {
  target.pack(lights, cameraWorld);
  return target;
}

/** @perFrame */
function splitByKind(
  lights: readonly PositionalLight[],
  { omniLights, spotLights, areaLights }: PositionalLightWords
): void {
  let omniCount = 0;
  let spotCount = 0;
  let areaCount = 0;
  for (let index = 0; index < lights.length; index++) {
    const light = lights[index]!;
    if (light.area) areaLights[areaCount++] = light;
    else if (light.isSpot) spotLights[spotCount++] = light;
    else omniLights[omniCount++] = light;
  }
  truncate(omniLights, omniCount);
  truncate(spotLights, spotCount);
  truncate(areaLights, areaCount);
}

// Each row copies both vectors before it reads more properties of the light.
const position = new THREE.Vector3();
const direction = new THREE.Vector3();
const identity = new THREE.Matrix4();
const NO_WORDS = new Uint32Array(0);

/** `Projection::set_light_bias` (`projection.cpp:809-828`), by columns. */
const LIGHT_BIAS = new THREE.Matrix4().fromArray([
  0.5, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5, 0.5, 0.5, 1,
]);

/** `set_depth_correction(false, true, false)` (`light_storage.cpp:1008-1009`). */
const REVERSED_DEPTH = new THREE.Matrix4().fromArray(compatibilityDepthCorrection(false));

/** The members both renderers' `LightData` holds, each at its first word in a row. */
type LightRow = Readonly<Record<keyof typeof GLES3_LIGHT_DATA_ROW, number>>;

/**
 * Writes `light` as `view` sees it into the row of `target` that starts at word `at`.
 * @perFrame light_storage.cpp:828-891, rasterizer_scene_gles3.cpp:1840-1933
 */
export function writeLightRow(
  light: PositionalLight,
  view: THREE.Matrix4,
  { floats, words }: { readonly floats: Float32Array; readonly words: Uint32Array },
  row: LightRow,
  at: number
): void {
  // A host getter can start another draw. Read the inputs before filling the shared vectors.
  const { transform, color, range } = light;
  const { r, g, b } = color;
  // light_storage.cpp:865-885
  const energy = light.energy * Math.PI;
  position.setFromMatrixPosition(transform).applyMatrix4(view);
  direction.set(0, 0, -1).transformDirection(transform).transformDirection(view);
  position.toArray(floats, at + row.position);
  floats[at + row.invRadius] = 1 / Math.max(0.001, range);
  direction.toArray(floats, at + row.direction);
  floats[at + row.size] = light.size;
  floats[at + row.color] = r * energy;
  floats[at + row.color + 1] = g * energy;
  floats[at + row.color + 2] = b * energy;
  floats[at + row.attenuation] = light.attenuation;
  floats[at + row.coneAttenuation] = 1 / light.spotAttenuation;
  floats[at + row.coneAngle] = Math.cos(degToRad(light.spotAngle));
  floats[at + row.specularAmount] = light.specular * 2;
  words[at + row.bakeMode] = light.bakeMode;
}

/** One buffer of light rows in nearest-first order. */
class LightRows {
  private at = 0;
  words: Uint32Array = NO_WORDS;
  floats: Float32Array = new Float32Array(NO_WORDS.buffer);

  constructor(private readonly view: LightView) {}

  /** @perFrame */
  write(
    lights: PositionalLight[],
    cameraWorld: THREE.Matrix4,
    target: PositionalLightWords,
    firstBox: number
  ): void {
    const count = lights.length * LIGHT_DATA_WORDS;
    if (this.words.length !== count) {
      this.words = count ? new Uint32Array(count) : NO_WORDS;
      this.floats = new Float32Array(this.words.buffer);
    } else if (count) this.words.fill(0);
    if (!count) return;
    const { cameraView, compareByDistance } = this.view;
    lights.sort(compareByDistance);
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      if (writeClusterBox(target.boxes, firstBox + index, light, this.view)) target.coverageChanged = true;
      this.at = index * LIGHT_DATA_WORDS;
      this.writeLight(light, cameraView);
      if (light.shadow) this.writeShadow(light, light.shadow, cameraWorld);
      if (light.projectorRect) this.writeProjector(light.isSpot, light.projectorRect);
      if (light.area) this.writeArea(light, light.area, cameraView);
    }
  }

  /** @perFrame */
  writeLight(light: PositionalLight, view: THREE.Matrix4): void {
    const { at, floats, words } = this;
    writeLightRow(light, view, this, ROW, at);
    words[at + ROW.mask] = light.cullMask >>> 0;
    floats[at + ROW.volumetricFogEnergy] = light.volumetricFogEnergy;
  }

  /** @perFrame 4.7.2 light_storage.cpp:1081-1100,1132-1141 */
  writeArea(light: PositionalLight, area: AreaLightShape, view: THREE.Matrix4): void {
    const { at, floats } = this;
    const { lightView, direction } = this.view;
    lightView.multiplyMatrices(view, light.transform);
    direction
      .set(1, 0, 0)
      .transformDirection(lightView)
      .multiplyScalar(area.size.x)
      .toArray(floats, at + ROW.areaWidth);
    direction
      .set(0, 1, 0)
      .transformDirection(lightView)
      .multiplyScalar(area.size.y)
      .toArray(floats, at + ROW.areaHeight);
    floats[at + ROW.coneAttenuation] = 1 / (Math.max(0.001, light.range) + area.size.length() / 2);
    if (!area.texture) return;
    const { rect, maxMipmap } = area.texture;
    rect.toArray(floats, at + ROW.projectorRect);
    floats[at + ROW.coneAngle] = maxMipmap;
  }

  /** @perFrame light_storage.cpp:966-1036 */
  writeShadow(light: PositionalLight, shadow: PositionalShadow, cameraWorld: THREE.Matrix4): void {
    const { at, floats } = this;
    const { atlasRect } = shadow;
    floats[at + ROW.shadowOpacity] = shadow.opacity;
    floats[at + ROW.shadowNormalBias] = positionalShadowNormalBias(shadow.normalBias, shadow.slotTexels);
    floats[at + ROW.transmittanceBias] = shadow.transmittanceBias;
    atlasRect.toArray(floats, at + ROW.atlasRect);
    const { lightView, shadowMatrix } = this.view;
    const toLight = lightView.copy(shadow.lightToWorld).invert().multiply(cameraWorld);
    const searches = searchesForBlockers(light.size, shadow.blur);
    const scale = positionalSoftShadowScale(
      light.size,
      shadow.blur,
      shadow.qualityRadius ?? DEFAULT_SHADOW_QUALITY.radius
    );
    floats[at + ROW.softShadowScale] = scale;
    if (light.isSpot) {
      const projection = shadow.projection ?? identity;
      const matrix = shadowMatrix
        .copy(LIGHT_BIAS)
        .multiply(REVERSED_DEPTH)
        .multiply(projection)
        .multiply(toLight);
      floats.set(matrix.elements, at + ROW.shadowMatrix);
      floats[at + ROW.shadowBias] = spotShadowDepthBias(shadow.bias, scale);
      floats[at + ROW.softShadowSize] = searches ? spotPenumbra(light, atlasRect.z) : 0;
      return;
    }
    floats.set(toLight.elements, at + ROW.shadowMatrix);
    floats[at + ROW.shadowBias] = shadow.bias;
    floats[at + ROW.softShadowSize] = searches ? light.size : 0;
    // An area light's one paraboloid keeps its direction (4.7.2 `light_storage.cpp:1197-1199`).
    if (light.area) return;
    floats[at + ROW.direction] = (shadow.paraboloidStep?.[0] ?? 0) * atlasRect.z;
    floats[at + ROW.direction + 1] = (shadow.paraboloidStep?.[1] ?? 0) * atlasRect.w;
  }

  /** @perFrame light_storage.cpp:940-958 */
  writeProjector(isSpot: boolean, rect: THREE.Vector4): void {
    const at = this.at + ROW.projectorRect;
    this.floats[at] = rect.x;
    this.floats[at + 1] = isSpot ? rect.y + rect.w : rect.y;
    this.floats[at + 2] = rect.z;
    this.floats[at + 3] = isSpot ? -rect.w : rect.w * 0.5;
  }
}

/** The light's half size over its range, over the slope of its cone, in units of the atlas. */
function spotPenumbra(light: PositionalLight, slotWidth: number): number {
  const slope = Math.tan(degToRad(light.spotAngle));
  return ((light.size * 0.5) / Math.max(0.001, light.range) / slope) * slotWidth;
}

const UNIT_SCALE: Readonly<THREE.Vector3> = new THREE.Vector3(1, 1, 1);

class LightBox implements ClusterBox {
  type: ClusterBox['type'] = ClusterElement.OMNI_LIGHT;
  shape: NonNullable<ClusterBox['shape']> = 'sphere';
  readonly transform = new THREE.Matrix4();
  readonly halfSize = new THREE.Vector3();
}

/** @perFrame 4.7.2 cluster_builder_rd.h:245-367 */
function writeClusterBox(boxes: LightBox[], index: number, light: PositionalLight, view: LightView): boolean {
  const { position, rotation, scale, cameraRotation, boxTransform, halfSize, offset } = view;
  light.transform.decompose(position, rotation, scale);
  const radius = Math.max(0.001, light.range) * ((scale.x + scale.y + scale.z) / 3);
  const box = boxes[index] ?? (boxes[index] = new LightBox());
  const type = light.area
    ? ClusterElement.AREA_LIGHT
    : light.isSpot
      ? ClusterElement.SPOT_LIGHT
      : ClusterElement.OMNI_LIGHT;
  const sphere = !light.area && (!light.isSpot || light.spotAngle > WIDE_SPOT_ANGLE_THRESHOLD_DEG);
  const shape = sphere ? 'sphere' : light.area ? 'box' : 'cone';
  if (sphere) {
    boxTransform.compose(position, cameraRotation, UNIT_SCALE);
    halfSize.setScalar(radius);
  } else {
    boxTransform.compose(position, rotation, UNIT_SCALE).multiply(offset.makeTranslation(0, 0, -radius / 2));
    if (light.area) {
      const { size } = light.area;
      halfSize.set(size.x / 2 + radius, size.y / 2 + radius, radius / 2);
    } else {
      const coneRadius = Math.tan(degToRad(light.spotAngle)) * radius;
      halfSize.set(coneRadius, coneRadius, radius / 2);
    }
  }
  // A light's scale affects its volume even when its packed words stay the same.
  if (
    box.type === type &&
    box.shape === shape &&
    box.transform.equals(boxTransform) &&
    box.halfSize.equals(halfSize)
  )
    return false;
  box.type = type;
  box.shape = shape;
  box.transform.copy(boxTransform);
  box.halfSize.copy(halfSize);
  return true;
}

const localBounds = new LightBounds();

/**
 * The light's local bounds placed in world space (`light_storage.cpp:428-455`, 4.7.2 `:529-534`).
 * @perFrame
 */
export function lightBox(light: PositionalLight, target: THREE.Box3): THREE.Box3 {
  const { min, max } = light.area
    ? areaLightBounds(light.range, light.area.size, localBounds)
    : positionalLightBounds(
        storedReal(light.range),
        light.isSpot ? degToRadf(light.spotAngle) : null,
        localBounds
      );
  target.min.fromArray(min);
  target.max.fromArray(max);
  return transformStoredBox(target, light.transform);
}

/** Meets every light's box: a draw of instances without a known box pairs as a MultiMesh with no AABB. */
export const EVERYWHERE = new THREE.Box3(
  new THREE.Vector3(-Infinity, -Infinity, -Infinity),
  new THREE.Vector3(Infinity, Infinity, Infinity)
);

/** @notPerFrame the pool grows only for a new high count of pairing lights */
export function growBoxes(boxes: THREE.Box3[]): THREE.Box3 {
  const box = new THREE.Box3();
  boxes.push(box);
  return box;
}

// The renderer supplies one immutable light list per render. Package callers may edit theirs between calls.
export class RenderLightPairs {
  rows: readonly PositionalLight[] = [];
  hasShadow = false;
  hasProjector = false;
  hasAreaLight = false;
  private readonly candidates: PositionalLight[] = [];
  private readonly boxes: PairingBounds[] = [];
  private readonly world = new THREE.Box3();
  private mask = 0;

  /** @perFrame */
  update(lights: readonly PositionalLight[]): void {
    let count = 0;
    this.rows = lights;
    this.mask = 0;
    this.hasShadow = false;
    this.hasProjector = false;
    this.hasAreaLight = false;
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      this.hasShadow ||= light.shadow !== undefined;
      this.hasProjector ||= light.projectorRect !== undefined;
      this.hasAreaLight ||= light.area !== undefined;
      if (!light.cullMask || !(light.size > CMP_EPSILON || light.projectorRect !== undefined)) continue;
      this.mask |= light.cullMask;
      this.candidates[count] = light;
      (this.boxes[count] ??= new PairingBounds()).set(lightBox(light, this.world));
      count++;
    }
    truncate(this.candidates, count);
  }

  hasLayer(layers: number): boolean {
    return (this.mask & layers) !== 0;
  }

  /**
   * The lights paired in `box` on `layers`, as bits of `PAIRED_SOFT_SHADOWS` and `PAIRED_PROJECTOR`.
   * @perFrame
   */
  flagsForBox(box: THREE.Box3, layers: number): number {
    return pairedFlagsIn(this.candidates, box, layers, this.boxes);
  }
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
  return pairedLightsOfFlags(pairedFlagsIn(lights, box, layers));
}

/** A paired light with a size. */
export const PAIRED_SOFT_SHADOWS = 1;
/** A paired light with a projector. */
export const PAIRED_PROJECTOR = 2;
const PAIRED_ALL = PAIRED_SOFT_SHADOWS | PAIRED_PROJECTOR;

/** @perFrame */
export function pairedLightsOfFlags(flags: number): PairedLights {
  return {
    hasSoftShadows: (flags & PAIRED_SOFT_SHADOWS) !== 0,
    hasProjector: (flags & PAIRED_PROJECTOR) !== 0,
  };
}

// A light getter can start another query with the same box.
const queries = new StatePerRender(() => ({
  object: new PairingBounds(),
  light: new PairingBounds(),
  world: new THREE.Box3(),
}));

/** @perFrame renderer_scene_cull.cpp:1786, renderer_scene_cull.h:828 */
function pairedFlagsIn(
  lights: readonly PositionalLight[],
  box: THREE.Box3,
  layers: number,
  boxes?: readonly PairingBounds[]
): number {
  if (!lights.length) return 0;
  queries.enter();
  try {
    const query = queries.now();
    let flags = 0;
    let objectBounds: PairingBounds | undefined;
    for (let index = 0; index < lights.length; index++) {
      const light = lights[index]!;
      const adds =
        (light.size > CMP_EPSILON ? PAIRED_SOFT_SHADOWS : 0) |
        (light.projectorRect !== undefined ? PAIRED_PROJECTOR : 0);
      if (!(adds & ~flags) || !(light.cullMask & layers)) continue;
      objectBounds ??= query.object.set(box);
      const world = boxes ? boxes[index]! : query.light.set(lightBox(light, query.world));
      if (!world.overlaps(objectBounds)) continue;
      flags |= adds;
      if (flags === PAIRED_ALL) break;
    }
    return flags;
  } finally {
    queries.leave();
  }
}
