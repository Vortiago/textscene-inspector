import {
  EmissionShape,
  PARTICLE_COLLISION_MODE_NAMES,
  PARTICLE_SUB_EMITTER_MODE_NAMES,
} from '../../godot/scene/particles3d.js';
import { VARIANT_TYPE } from '../../godot/variant/variantType.js';
import { flagOf, numberOf, readSlot } from './particleProcessMaterialProperties.js';

/** The texture properties the key reads (`particle_process_material.cpp:2220-2304`). */
const TEXTURE_PROPERTIES = [
  'angle_curve',
  'angular_velocity_curve',
  'directional_velocity_curve',
  'orbit_velocity_curve',
  'radial_velocity_curve',
  'velocity_limit_curve',
  'linear_accel_curve',
  'radial_accel_curve',
  'tangential_accel_curve',
  'damping_curve',
  'scale_curve',
  'scale_over_velocity_curve',
  'color_ramp',
  'color_initial_ramp',
  'alpha_curve',
  'emission_curve',
  'hue_variation_curve',
  'anim_speed_curve',
  'anim_offset_curve',
  'turbulence_influence_over_life',
  'emission_color_texture',
] as const;

export type TextureProperty = (typeof TEXTURE_PROPERTIES)[number];

export interface ParticleFlags {
  readonly alignYToVelocity: boolean;
  readonly rotateY: boolean;
  readonly disableZ: boolean;
  readonly dampingAsFriction: boolean;
}

/** The inputs of `_compute_key` (`particle_process_material.h:158`), the only ones that change the text. */
export interface ParticleProcessKey {
  readonly emissionShape: number;
  readonly hasEmissionColor: boolean;
  /** The constant's name, or `UNKNOWN_<value>` past the enum. */
  readonly subEmitter: string;
  /** The constant's name, or `UNKNOWN_<value>` past the enum. */
  readonly collision: string;
  readonly isAttractorEnabled: boolean;
  readonly collisionScale: boolean;
  readonly turbulenceEnabled: boolean;
  readonly textures: ReadonlySet<TextureProperty>;
  readonly flags: ParticleFlags;
  /** The text reads `.r` of a CurveTexture and `.b` of any other class. */
  readonly orbitCurveClass: string | undefined;
}

function modeName(names: Readonly<Record<number, string>>, mode: number): string {
  return names[mode] ?? `UNKNOWN_${mode}`;
}

const EMISSION_SHAPE_COUNT = Object.keys(EmissionShape).length;

function boolProperty(
  properties: Readonly<Record<string, string>>,
  name: string,
  fallback: boolean
): boolean {
  const value = readSlot(properties, name, VARIANT_TYPE.BOOL);
  return value ? flagOf(value) : fallback;
}

function intProperty(properties: Readonly<Record<string, string>>, name: string): number {
  const value = readSlot(properties, name, VARIANT_TYPE.INT);
  return value ? numberOf(value) : 0;
}

/** A shape past the enum leaves the shape unchanged (`particle_process_material.cpp:1630`). */
function emissionShapeOf(properties: Readonly<Record<string, string>>): number {
  const shape = intProperty(properties, 'emission_shape');
  return shape >= 0 && shape < EMISSION_SHAPE_COUNT ? shape : EmissionShape.POINT;
}

export function particleProcessKey(
  properties: Readonly<Record<string, string>>,
  textureClasses: Readonly<Record<string, string>>
): ParticleProcessKey {
  const textures = new Set(TEXTURE_PROPERTIES.filter((name) => name in textureClasses));
  const emissionShape = emissionShapeOf(properties);
  return {
    emissionShape,
    hasEmissionColor: emissionShape >= EmissionShape.POINTS && textures.has('emission_color_texture'),
    subEmitter: modeName(PARTICLE_SUB_EMITTER_MODE_NAMES, intProperty(properties, 'sub_emitter_mode')),
    collision: modeName(PARTICLE_COLLISION_MODE_NAMES, intProperty(properties, 'collision_mode')),
    isAttractorEnabled: boolProperty(properties, 'attractor_interaction_enabled', true),
    collisionScale: boolProperty(properties, 'collision_use_scale', false),
    turbulenceEnabled: boolProperty(properties, 'turbulence_enabled', false),
    textures,
    flags: {
      alignYToVelocity: boolProperty(properties, 'particle_flag_align_y', false),
      rotateY: boolProperty(properties, 'particle_flag_rotate_y', false),
      disableZ: boolProperty(properties, 'particle_flag_disable_z', false),
      dampingAsFriction: boolProperty(properties, 'particle_flag_damping_as_friction', false),
    },
    orbitCurveClass: textureClasses['orbit_velocity_curve'],
  };
}

/** Two keys with one signature share a shader (`particle_process_material.h:111-131`). */
export function keySignature(key: ParticleProcessKey): string {
  return JSON.stringify([
    key.emissionShape,
    key.hasEmissionColor,
    key.subEmitter,
    key.collision,
    key.isAttractorEnabled,
    key.collisionScale,
    key.turbulenceEnabled,
    [...key.textures].filter((name) => name !== 'emission_color_texture').sort(),
    key.flags,
    key.orbitCurveClass === 'CurveXYZTexture',
  ]);
}
