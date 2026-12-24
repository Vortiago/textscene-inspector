import { linearToSrgb } from '../math/color.js';
import { CMP_EPSILON, radToDegf } from '../math/math.js';
import { storedReal as f } from '../math/real.js';
import { componentLiteral, floatLiteral } from '../variant/variantWriter.js';
import { isGltfJsonObject, type GltfJsonObject } from './gltf.js';

/** The node a glTF light or camera imports as, with the values that differ from its class defaults. */
export interface GltfNodeContent {
  readonly className: string;
  /** Each value as the text a scene file stores. */
  readonly properties: Readonly<Record<string, string>>;
}

type Properties = Record<string, string>;

function storeFloat(properties: Properties, name: string, value: number, classDefault: number): void {
  if (value !== classDefault) properties[name] = floatLiteral(value);
}

const storedNumber = (value: unknown, absent: number): number =>
  f(typeof value === 'number' ? value : absent);

// gltf_light.cpp:167,172
const MAX_LIGHT_RANGE = 4096;

// gltf_light.cpp:185
const LIGHT_ATTENUATION = 2;

// light_3d.cpp:473-481
const LIGHT_DEFAULTS = { energy: 1, range: 5, attenuation: 1, spotAngle: 45, spotAngleAttenuation: 1 };

// gltf_light.cpp:184,197-203
function lightColour(color: unknown): string | null {
  if (!Array.isArray(color) || color.length !== 3) return null;
  const channels = color.map((channel) => linearToSrgb(storedNumber(channel, 0)));
  if (channels.every((channel) => channel === 1)) return null;
  return `Color(${channels.map(componentLiteral).join(', ')}, 1)`;
}

// gltf_light.cpp:173-178
function storeSpotCone(properties: Properties, spot: GltfJsonObject): void {
  const inner = storedNumber(spot['innerConeAngle'], 0);
  const outer = storedNumber(spot['outerConeAngle'], 0);
  storeFloat(properties, 'spot_angle', radToDegf(outer), LIGHT_DEFAULTS.spotAngle);
  const attenuation = f(0.2 / f(1 - f(inner / outer)) - 0.1);
  storeFloat(properties, 'spot_angle_attenuation', attenuation, LIGHT_DEFAULTS.spotAngleAttenuation);
}

/** The node of a `KHR_lights_punctual` light, or null where the importer builds none. */
export function lightContent(light: unknown): GltfNodeContent | null {
  if (!isGltfJsonObject(light)) return null;
  const { type, color, intensity, range, spot } = light;
  const properties: Properties = {};
  const colour = lightColour(color);
  if (colour) properties['light_color'] = colour;
  storeFloat(properties, 'light_energy', storedNumber(intensity, 1), LIGHT_DEFAULTS.energy);
  if (type === 'directional') return { className: 'DirectionalLight3D', properties };
  if (type !== 'point' && type !== 'spot') return null;
  const prefix = type === 'point' ? 'omni' : 'spot';
  const clampedRange = Math.min(Math.max(storedNumber(range, Infinity), 0), MAX_LIGHT_RANGE);
  storeFloat(properties, `${prefix}_range`, clampedRange, LIGHT_DEFAULTS.range);
  storeFloat(properties, `${prefix}_attenuation`, LIGHT_ATTENUATION, LIGHT_DEFAULTS.attenuation);
  if (type === 'point') return { className: 'OmniLight3D', properties };
  storeSpotCone(properties, isGltfJsonObject(spot) ? spot : {});
  return { className: 'SpotLight3D', properties };
}

// camera_3d.h:68-73
const CAMERA_DEFAULTS = { fov: 75, size: 1, near: f(0.05), far: 4000 };

// camera_3d.cpp:725
const isFovAccepted = (fov: number) => fov >= 1 && fov <= 179;

// gltf_camera.cpp:109-116
function perspectiveProperties(perspective: unknown): Properties {
  const properties: Properties = {};
  if (!isGltfJsonObject(perspective)) return properties;
  const { yfov, znear, zfar } = perspective;
  const fov = radToDegf(storedNumber(yfov, 0));
  if (isFovAccepted(fov)) storeFloat(properties, 'fov', fov, CAMERA_DEFAULTS.fov);
  storeFloat(properties, 'near', storedNumber(znear, 0), CAMERA_DEFAULTS.near);
  storeFloat(properties, 'far', storedNumber(zfar, CAMERA_DEFAULTS.far), CAMERA_DEFAULTS.far);
  return properties;
}

// gltf_camera.cpp:119-124
function orthographicProperties(orthographic: unknown): Properties {
  const properties: Properties = { projection: '1' };
  if (!isGltfJsonObject(orthographic)) return properties;
  const { ymag, znear, zfar } = orthographic;
  const size = f(storedNumber(ymag, 0) * 2);
  // camera_3d.cpp:731
  if (size > CMP_EPSILON) storeFloat(properties, 'size', size, CAMERA_DEFAULTS.size);
  storeFloat(properties, 'near', storedNumber(znear, 0), CAMERA_DEFAULTS.near);
  storeFloat(properties, 'far', storedNumber(zfar, 0), CAMERA_DEFAULTS.far);
  return properties;
}

/** The Camera3D of a glTF camera, or null where the importer builds none. */
export function cameraContent(camera: unknown): GltfNodeContent | null {
  if (!isGltfJsonObject(camera) || typeof camera['type'] !== 'string') return null;
  const className = 'Camera3D';
  const { type, perspective, orthographic } = camera;
  if (type === 'orthographic') return { className, properties: orthographicProperties(orthographic) };
  return { className, properties: type === 'perspective' ? perspectiveProperties(perspective) : {} };
}
