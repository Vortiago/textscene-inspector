import { storedReal } from '../../godot/math/real.js';
import { wrapInt32 } from '../../godot/variant/cInteger.js';
import { VARIANT_TYPE } from '../../godot/variant/variantType.js';
import { varToStr } from '../../godot/variant/varToStr.js';
import type { VariantValue } from '../../godot/variant/variantValue.js';
import { flagOf, numberOf, readSlot } from './particleProcessMaterialProperties.js';

type Vector3Components = readonly [number, number, number];

/** The property stem and the uniform stem of each ranged parameter (`particle_process_material.h:49-68`). */
const PARAMETER_STEMS = [
  ['initial_velocity', 'initial_linear_velocity'],
  ['angular_velocity', 'angular_velocity'],
  ['orbit_velocity', 'orbit_velocity'],
  ['linear_accel', 'linear_accel'],
  ['radial_accel', 'radial_accel'],
  ['tangential_accel', 'tangent_accel'],
  ['damping', 'damping'],
  ['angle', 'initial_angle'],
  ['scale', 'scale'],
  ['hue_variation', 'hue_variation'],
  ['anim_speed', 'anim_speed'],
  ['anim_offset', 'anim_offset'],
  ['turbulence_influence', 'turbulence_influence'],
  ['turbulence_initial_displacement', 'turbulence_initial_displacement'],
  ['radial_velocity', 'radial_velocity'],
  ['directional_velocity', 'directional_velocity'],
  ['scale_over_velocity', 'scale_over_velocity'],
] as const;

const PARAMETER_UNIFORM_STEMS: ReadonlyMap<string, string> = new Map(PARAMETER_STEMS);

/** The constructor's value for the first twelve parameters (`particle_process_material.cpp:2379-2402`). */
const CONSTRUCTED_PARAMETERS = [
  ['initial_linear_velocity', 0],
  ['angular_velocity', 0],
  ['orbit_velocity', 0],
  ['linear_accel', 0],
  ['radial_accel', 0],
  ['tangent_accel', 0],
  ['damping', 0],
  ['initial_angle', 0],
  ['scale', 1],
  ['hue_variation', 0],
  ['anim_speed', 0],
  ['anim_offset', 0],
] as const;

/** A zero gravity uploads this, an up vector (`particle_process_material.cpp:1856`). */
const ZERO_GRAVITY_UNIFORM: Vector3Components = [0, -0.000001, 0];

/** Each step in single precision (`particle_process_material.cpp:1822-1826`). */
function shaderTurbulenceNoiseScale(noiseScale: number): number {
  const frequencyAtZero = 4;
  const maxSliderValue = 10;
  const curveExponent = 0.25;
  const curveRescale = storedReal(frequencyAtZero / storedReal(Math.pow(maxSliderValue, curveExponent)));
  const curved = storedReal(Math.pow(storedReal(noiseScale), curveExponent));
  return storedReal(storedReal(curved * curveRescale) - frequencyAtZero);
}

/** The setters of a ParticleProcessMaterial, each recording what `material_set_param` receives. */
class MaterialUploads {
  /** Variant text by uniform name. */
  readonly parameters: Record<string, string> = {};
  private readonly ranges = new Map<string, { min: number; max: number }>(
    PARAMETER_STEMS.map(([, uniformStem]) => [uniformStem, { min: 0, max: 0 }])
  );

  real(uniform: string, value: number): void {
    this.upload(uniform, { type: VARIANT_TYPE.FLOAT, value: storedReal(value) });
  }

  double(uniform: string, value: number): void {
    this.upload(uniform, { type: VARIANT_TYPE.FLOAT, value });
  }

  int(uniform: string, value: number): void {
    this.upload(uniform, { type: VARIANT_TYPE.INT, value: wrapInt32(value) });
  }

  bool(uniform: string, value: boolean): void {
    this.upload(uniform, { type: VARIANT_TYPE.BOOL, value });
  }

  vector3(uniform: string, components: readonly number[]): void {
    this.upload(uniform, { type: VARIANT_TYPE.VECTOR3, value: components.map(storedReal) });
  }

  color(uniform: string, components: readonly number[]): void {
    this.upload(uniform, { type: VARIANT_TYPE.COLOR, value: components.map(storedReal) });
  }

  setParameterMinimum(uniformStem: string, value: number): void {
    const range = this.rangeOf(uniformStem);
    range.min = storedReal(value);
    if (range.min > range.max) this.setParameterMaximum(uniformStem, value);
    this.real(`${uniformStem}_min`, value);
  }

  setParameterMaximum(uniformStem: string, value: number): void {
    const range = this.rangeOf(uniformStem);
    range.max = storedReal(value);
    if (range.min > range.max) this.setParameterMinimum(uniformStem, value);
    this.real(`${uniformStem}_max`, value);
  }

  setGravity(gravity: readonly number[]): void {
    const isZero = gravity.every((component) => component === 0);
    this.vector3('gravity', isZero ? ZERO_GRAVITY_UNIFORM : gravity);
  }

  setTurbulenceNoiseScale(noiseScale: number): void {
    this.real('turbulence_noise_scale', shaderTurbulenceNoiseScale(noiseScale));
  }

  /** The uniform holds the period (`particle_process_material.cpp:1965`). */
  setSubEmitterFrequency(frequency: number): void {
    this.double('sub_emitter_frequency', 1 / frequency);
  }

  private rangeOf(uniformStem: string): { min: number; max: number } {
    const range = this.ranges.get(uniformStem);
    if (!range) throw new Error(`expected a parameter stem, got ${uniformStem}`);
    return range;
  }

  private upload(uniform: string, value: VariantValue): void {
    this.parameters[uniform] = varToStr(value);
  }
}

/** The constructor's uploads (`particle_process_material.cpp:2376-2447`). */
function constructedUploads(): MaterialUploads {
  const uploads = new MaterialUploads();
  uploads.vector3('direction', [1, 0, 0]);
  uploads.real('spread', 45);
  uploads.real('flatness', 0);
  for (const [stem, value] of CONSTRUCTED_PARAMETERS) uploads.setParameterMinimum(stem, value);
  for (const [stem, value] of CONSTRUCTED_PARAMETERS) uploads.setParameterMaximum(stem, value);
  uploads.setParameterMinimum('directional_velocity', 1);
  uploads.setParameterMaximum('directional_velocity', 1);
  uploads.real('emission_sphere_radius', 1);
  uploads.vector3('emission_box_extents', [1, 1, 1]);
  uploads.vector3('emission_ring_axis', [0, 0, 1]);
  uploads.real('emission_ring_height', 1);
  uploads.real('emission_ring_radius', 1);
  uploads.real('emission_ring_inner_radius', 0);
  uploads.real('emission_ring_cone_angle', 90);
  uploads.vector3('emission_shape_offset', [0, 0, 0]);
  uploads.vector3('emission_shape_scale', [1, 1, 1]);
  uploads.vector3('turbulence_noise_speed', [0, 0, 0]);
  uploads.real('turbulence_noise_strength', 1);
  uploads.setTurbulenceNoiseScale(9);
  uploads.real('turbulence_noise_speed_random', 0.2);
  uploads.setParameterMinimum('turbulence_influence', 0.1);
  uploads.setParameterMaximum('turbulence_influence', 0.1);
  uploads.setParameterMinimum('turbulence_initial_displacement', 0);
  uploads.setParameterMaximum('turbulence_initial_displacement', 0);
  uploads.setGravity([0, -9.8, 0]);
  uploads.double('lifetime_randomness', 0);
  uploads.setSubEmitterFrequency(4);
  uploads.int('sub_emitter_amount_at_end', 1);
  uploads.int('sub_emitter_amount_at_collision', 1);
  uploads.int('sub_emitter_amount_at_start', 1);
  uploads.bool('sub_emitter_keep_velocity', false);
  uploads.real('collision_bounce', 0);
  uploads.real('collision_friction', 0);
  uploads.color('color_value', [1, 1, 1, 1]);
  return uploads;
}

interface PropertySetter {
  readonly property: string;
  readonly slot: number;
  readonly apply: (uploads: MaterialUploads, value: VariantValue) => void;
}

/** Each kind reads its value and uploads it; `target` is the uniform, or the stem of a range. */
const UPLOAD_KINDS = {
  real: { slot: VARIANT_TYPE.FLOAT, apply: (u, target, v) => u.real(target, numberOf(v)) },
  double: { slot: VARIANT_TYPE.FLOAT, apply: (u, target, v) => u.double(target, numberOf(v)) },
  int: { slot: VARIANT_TYPE.INT, apply: (u, target, v) => u.int(target, numberOf(v)) },
  bool: { slot: VARIANT_TYPE.BOOL, apply: (u, target, v) => u.bool(target, flagOf(v)) },
  vector3: { slot: VARIANT_TYPE.VECTOR3, apply: (u, target, v) => u.vector3(target, componentsOfValue(v)) },
  color: { slot: VARIANT_TYPE.COLOR, apply: (u, target, v) => u.color(target, componentsOfValue(v)) },
  minimum: { slot: VARIANT_TYPE.FLOAT, apply: (u, target, v) => u.setParameterMinimum(target, numberOf(v)) },
  maximum: { slot: VARIANT_TYPE.FLOAT, apply: (u, target, v) => u.setParameterMaximum(target, numberOf(v)) },
  gravity: { slot: VARIANT_TYPE.VECTOR3, apply: (u, _target, v) => u.setGravity(componentsOfValue(v)) },
  noiseScale: { slot: VARIANT_TYPE.FLOAT, apply: (u, _target, v) => u.setTurbulenceNoiseScale(numberOf(v)) },
  subEmitterFrequency: {
    slot: VARIANT_TYPE.FLOAT,
    apply: (u, _target, v) => u.setSubEmitterFrequency(numberOf(v)),
  },
} satisfies Record<
  string,
  { slot: number; apply: (uploads: MaterialUploads, target: string, value: VariantValue) => void }
>;

function setter(kind: keyof typeof UPLOAD_KINDS, property: string, target = property): PropertySetter {
  const { slot, apply } = UPLOAD_KINDS[kind];
  return { property, slot, apply: (uploads, value) => apply(uploads, target, value) };
}

function componentsOfValue(value: VariantValue): readonly number[] {
  if (value.type === VARIANT_TYPE.VECTOR3 || value.type === VARIANT_TYPE.COLOR) return value.value;
  throw new Error(`expected a VECTOR3 or COLOR value, got type ${value.type}`);
}

function parameterSetters(propertyStem: string): PropertySetter[] {
  const uniformStem = PARAMETER_UNIFORM_STEMS.get(propertyStem);
  if (uniformStem === undefined) throw new Error(`expected a parameter stem, got ${propertyStem}`);
  return [
    setter('minimum', `${propertyStem}_min`, uniformStem),
    setter('maximum', `${propertyStem}_max`, uniformStem),
  ];
}

/** Each uploading property in `_bind_methods` order (`particle_process_material.cpp:2220`). */
const SETTERS: readonly PropertySetter[] = [
  setter('double', 'lifetime_randomness'),
  setter('vector3', 'emission_shape_offset'),
  setter('vector3', 'emission_shape_scale'),
  setter('real', 'emission_sphere_radius'),
  setter('vector3', 'emission_box_extents'),
  setter('int', 'emission_point_count', 'emission_texture_point_count'),
  setter('vector3', 'emission_ring_axis'),
  setter('real', 'emission_ring_height'),
  setter('real', 'emission_ring_radius'),
  setter('real', 'emission_ring_inner_radius'),
  setter('real', 'emission_ring_cone_angle'),
  ...parameterSetters('angle'),
  setter('double', 'inherit_velocity_ratio', 'inherit_emitter_velocity_ratio'),
  setter('vector3', 'velocity_pivot'),
  setter('vector3', 'direction'),
  setter('real', 'spread'),
  setter('real', 'flatness'),
  ...parameterSetters('initial_velocity'),
  ...parameterSetters('angular_velocity'),
  ...parameterSetters('directional_velocity'),
  ...parameterSetters('orbit_velocity'),
  ...parameterSetters('radial_velocity'),
  setter('gravity', 'gravity'),
  ...parameterSetters('linear_accel'),
  ...parameterSetters('radial_accel'),
  ...parameterSetters('tangential_accel'),
  ...parameterSetters('damping'),
  ...parameterSetters('scale'),
  ...parameterSetters('scale_over_velocity'),
  setter('color', 'color', 'color_value'),
  ...parameterSetters('hue_variation'),
  ...parameterSetters('anim_speed'),
  ...parameterSetters('anim_offset'),
  setter('real', 'turbulence_noise_strength'),
  setter('noiseScale', 'turbulence_noise_scale'),
  setter('vector3', 'turbulence_noise_speed'),
  setter('real', 'turbulence_noise_speed_random'),
  ...parameterSetters('turbulence_influence'),
  ...parameterSetters('turbulence_initial_displacement'),
  setter('real', 'collision_friction'),
  setter('real', 'collision_bounce'),
  setter('subEmitterFrequency', 'sub_emitter_frequency'),
  setter('int', 'sub_emitter_amount_at_end'),
  setter('int', 'sub_emitter_amount_at_collision'),
  setter('int', 'sub_emitter_amount_at_start'),
  setter('bool', 'sub_emitter_keep_velocity'),
];

/** What `material_get_param` returns for each uniform the file's setters upload. */
export function uploadedParameters(properties: Readonly<Record<string, string>>): Record<string, string> {
  const uploads = constructedUploads();
  for (const { property, slot, apply } of SETTERS) {
    const value = readSlot(properties, property, slot);
    if (value) apply(uploads, value);
  }
  return uploads.parameters;
}
