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

const realSetter = (property: string, uniform = property): PropertySetter => ({
  property,
  slot: VARIANT_TYPE.FLOAT,
  apply: (uploads, value) => uploads.real(uniform, numberOf(value)),
});

const doubleSetter = (property: string, uniform = property): PropertySetter => ({
  property,
  slot: VARIANT_TYPE.FLOAT,
  apply: (uploads, value) => uploads.double(uniform, numberOf(value)),
});

const intSetter = (property: string, uniform = property): PropertySetter => ({
  property,
  slot: VARIANT_TYPE.INT,
  apply: (uploads, value) => uploads.int(uniform, numberOf(value)),
});

const vector3Setter = (property: string): PropertySetter => ({
  property,
  slot: VARIANT_TYPE.VECTOR3,
  apply: (uploads, value) => uploads.vector3(property, componentsOfValue(value)),
});

function componentsOfValue(value: VariantValue): readonly number[] {
  if (value.type === VARIANT_TYPE.VECTOR3 || value.type === VARIANT_TYPE.COLOR) return value.value;
  throw new Error(`expected a VECTOR3 or COLOR value, got type ${value.type}`);
}

function parameterSetters(propertyStem: string): PropertySetter[] {
  const uniformStem = PARAMETER_UNIFORM_STEMS.get(propertyStem);
  if (uniformStem === undefined) throw new Error(`expected a parameter stem, got ${propertyStem}`);
  return [
    {
      property: `${propertyStem}_min`,
      slot: VARIANT_TYPE.FLOAT,
      apply: (uploads, value) => uploads.setParameterMinimum(uniformStem, numberOf(value)),
    },
    {
      property: `${propertyStem}_max`,
      slot: VARIANT_TYPE.FLOAT,
      apply: (uploads, value) => uploads.setParameterMaximum(uniformStem, numberOf(value)),
    },
  ];
}

/** Each uploading property in `_bind_methods` order (`particle_process_material.cpp:2220`). */
const SETTERS: readonly PropertySetter[] = [
  doubleSetter('lifetime_randomness'),
  vector3Setter('emission_shape_offset'),
  vector3Setter('emission_shape_scale'),
  realSetter('emission_sphere_radius'),
  vector3Setter('emission_box_extents'),
  intSetter('emission_point_count', 'emission_texture_point_count'),
  vector3Setter('emission_ring_axis'),
  realSetter('emission_ring_height'),
  realSetter('emission_ring_radius'),
  realSetter('emission_ring_inner_radius'),
  realSetter('emission_ring_cone_angle'),
  ...parameterSetters('angle'),
  doubleSetter('inherit_velocity_ratio', 'inherit_emitter_velocity_ratio'),
  vector3Setter('velocity_pivot'),
  vector3Setter('direction'),
  realSetter('spread'),
  realSetter('flatness'),
  ...parameterSetters('initial_velocity'),
  ...parameterSetters('angular_velocity'),
  ...parameterSetters('directional_velocity'),
  ...parameterSetters('orbit_velocity'),
  ...parameterSetters('radial_velocity'),
  {
    property: 'gravity',
    slot: VARIANT_TYPE.VECTOR3,
    apply: (uploads, value) => uploads.setGravity(componentsOfValue(value)),
  },
  ...parameterSetters('linear_accel'),
  ...parameterSetters('radial_accel'),
  ...parameterSetters('tangential_accel'),
  ...parameterSetters('damping'),
  ...parameterSetters('scale'),
  ...parameterSetters('scale_over_velocity'),
  {
    property: 'color',
    slot: VARIANT_TYPE.COLOR,
    apply: (uploads, value) => uploads.color('color_value', componentsOfValue(value)),
  },
  ...parameterSetters('hue_variation'),
  ...parameterSetters('anim_speed'),
  ...parameterSetters('anim_offset'),
  realSetter('turbulence_noise_strength'),
  {
    property: 'turbulence_noise_scale',
    slot: VARIANT_TYPE.FLOAT,
    apply: (uploads, value) => uploads.setTurbulenceNoiseScale(numberOf(value)),
  },
  vector3Setter('turbulence_noise_speed'),
  realSetter('turbulence_noise_speed_random'),
  ...parameterSetters('turbulence_influence'),
  ...parameterSetters('turbulence_initial_displacement'),
  realSetter('collision_friction'),
  realSetter('collision_bounce'),
  {
    property: 'sub_emitter_frequency',
    slot: VARIANT_TYPE.FLOAT,
    apply: (uploads, value) => uploads.setSubEmitterFrequency(numberOf(value)),
  },
  intSetter('sub_emitter_amount_at_end'),
  intSetter('sub_emitter_amount_at_collision'),
  intSetter('sub_emitter_amount_at_start'),
  {
    property: 'sub_emitter_keep_velocity',
    slot: VARIANT_TYPE.BOOL,
    apply: (uploads, value) => uploads.bool('sub_emitter_keep_velocity', flagOf(value)),
  },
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
