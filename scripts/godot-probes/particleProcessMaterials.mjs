#!/usr/bin/env node
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from '../repoRoot.mjs';
import { checkGenerated, writeGenerated } from '../generatedFile.mjs';
import { SHADER_BETWEEN } from './shaderBetween.mjs';
import { requireGodotVersion, runGodotScript } from './godotRun.mjs';
import { godotVerdicts, verdictText } from './shaderVerdicts.mjs';

export const PARTICLE_PROCESS_MATERIALS_FILE = join(
  REPO_ROOT,
  'apps/textscene-three-godot-shaders/tests/materials/particleProcessMaterials.generated.json'
);

/** A texture stands in by its class: the key reads only whether it is valid, and orbit whether it is XYZ. */
const CURVE = 'CurveTexture';
const CURVE_XYZ = 'CurveXYZTexture';
const GRADIENT = 'GradientTexture1D';
const PLACEHOLDER = 'PlaceholderTexture2D';

/** Each texture property a file can set (\`particle_process_material.cpp:2220-2304\`), with each class its hint takes. */
const TEXTURE_PROPERTIES = [
  ['angle_curve', CURVE],
  ['angular_velocity_curve', CURVE],
  ['directional_velocity_curve', CURVE_XYZ],
  ['orbit_velocity_curve', CURVE],
  ['orbit_velocity_curve', CURVE_XYZ],
  ['radial_velocity_curve', CURVE],
  ['velocity_limit_curve', CURVE],
  ['linear_accel_curve', CURVE],
  ['radial_accel_curve', CURVE],
  ['tangential_accel_curve', CURVE],
  ['damping_curve', CURVE],
  ['scale_curve', CURVE],
  ['scale_curve', CURVE_XYZ],
  ['scale_over_velocity_curve', CURVE],
  ['scale_over_velocity_curve', CURVE_XYZ],
  ['color_ramp', GRADIENT],
  ['color_initial_ramp', GRADIENT],
  ['alpha_curve', CURVE],
  ['emission_curve', CURVE],
  ['hue_variation_curve', CURVE],
  ['anim_speed_curve', CURVE],
  ['anim_offset_curve', CURVE],
  ['turbulence_influence_over_life', CURVE],
];

const EVERY_TEXTURE = Object.fromEntries(
  TEXTURE_PROPERTIES.map(([property, textureClass]) => [
    property,
    property === 'orbit_velocity_curve' ? CURVE_XYZ : textureClass,
  ])
);

const FLAGS = [
  'particle_flag_align_y',
  'particle_flag_rotate_y',
  'particle_flag_disable_z',
  'particle_flag_damping_as_friction',
];

/** Each bit of \`MaterialKey\` (\`particle_process_material.h:111\`) on its own, then every bit at once. */
const TEXT_CASES = [
  {},
  ...[1, 2, 3, 4, 5, 6].map((emission_shape) => ({ emission_shape })),
  ...[3, 4, 5].map((emission_shape) => ({ emission_shape, emission_color_texture: PLACEHOLDER })),
  ...TEXTURE_PROPERTIES.map(([property, textureClass]) => ({ [property]: textureClass })),
  ...FLAGS.map((flag) => ({ [flag]: true })),
  ...[1, 2, 3, 4].map((sub_emitter_mode) => ({ sub_emitter_mode })),
  ...[1, 2].map((collision_mode) => ({ collision_mode })),
  { collision_mode: 1, collision_use_scale: true },
  { collision_use_scale: true },
  { attractor_interaction_enabled: false },
  { turbulence_enabled: true },
  ...[0, 1, 2, 3, 4, 5, 6].map((emission_shape) => ({
    emission_shape,
    emission_color_texture: PLACEHOLDER,
    ...EVERY_TEXTURE,
    ...Object.fromEntries(FLAGS.map((flag) => [flag, true])),
    sub_emitter_mode: (emission_shape % 4) + 1,
    collision_mode: (emission_shape % 2) + 1,
    collision_use_scale: true,
    turbulence_enabled: true,
  })),
];

/**
 * The values each setter uploads. A case names a factor or an offset for every stored number of the
 * material, so each property reaches its uniform with a value of its own: defaults, ordinary values,
 * 0, negative and past the hints.
 */
const PARAMETER_CASES = [
  { name: 'defaults' },
  { name: 'ordinary', offset: 0.37, step: 0.11 },
  { name: 'zero', offset: 0, step: 0 },
  { name: 'negative', offset: -1.5, step: -0.25 },
  { name: 'past the hints', offset: 900, step: 37 },
];

/** Modes whose properties \`_validate_property\` shows only while the mode is on. */
const MODE_TEMPLATES = [
  ...[1, 3, 4, 6].map((emission_shape) => ({ emission_shape })),
  ...[1, 2, 3, 4].map((sub_emitter_mode) => ({ sub_emitter_mode })),
  { collision_mode: 1, turbulence_enabled: true },
];

const LINE_PREFIX = 'PARTICLE_PROCESS_MATERIAL ';

const SCRIPT = `extends Node

func material_of(each: Dictionary) -> ParticleProcessMaterial:
	var material := ParticleProcessMaterial.new()
	for property in each:
		var value = each[property]
		if value is String:
			material.set(property, ClassDB.instantiate(value))
		else:
			material.set(property, value)
	return material

${SHADER_BETWEEN}
## A stored number, vector or colour of the material, not an enum, a flag or a resource.
func is_set_by_case(property: Dictionary) -> bool:
	if property.usage & PROPERTY_USAGE_STORAGE == 0 or property.hint == PROPERTY_HINT_ENUM:
		return false
	return property.type in [TYPE_FLOAT, TYPE_INT, TYPE_VECTOR2, TYPE_VECTOR3, TYPE_COLOR]

func scaled(value, number: float):
	match typeof(value):
		TYPE_INT: return int(number)
		TYPE_VECTOR2: return Vector2(number, number * 0.5)
		TYPE_VECTOR3: return Vector3(number, -number * 0.5, number * 0.25)
		TYPE_COLOR: return Color(fmod(absf(number), 1.0), 0.25, 0.75, 0.5)
	return number

## The properties of a parameter case, as the .tres file spells each value.
func properties_of(case: Dictionary) -> Dictionary:
	var properties := {}
	if not case.has("offset"):
		return properties
	var index := 0
	for template in templates():
		for property in template.get_property_list():
			if not is_set_by_case(property) or properties.has(property.name):
				continue
			var number: float = case.offset + case.step * index
			properties[property.name] = var_to_str(scaled(template.get(property.name), number))
			index += 1
	return properties

## Materials that between them show every property: \`_validate_property\` hides those of other modes.
func templates() -> Array[ParticleProcessMaterial]:
	var materials: Array[ParticleProcessMaterial] = []
	for each in ${JSON.stringify(MODE_TEMPLATES)}:
		materials.append(material_of(each))
	return materials

## A material of the same key may still be alive and share its shader (\`particle_process_material.cpp:175\`).
func text_of(each: Dictionary) -> String:
	var material := material_of(each)
	var code: String = await shader_of(material)
	if code == "":
		material = null
		await get_tree().process_frame
		code = await shader_of(material_of(each))
	return code

func uniform_names(code: String) -> PackedStringArray:
	var names := PackedStringArray()
	for found in RegEx.create_from_string("uniform +[a-z0-9]+ +([a-z_0-9]+)").search_all(code):
		names.append(found.get_string(1))
	return names

func parameters_of(material: Material, names: PackedStringArray) -> Dictionary:
	var values := {}
	for name in names:
		var value = RenderingServer.material_get_param(material.get_rid(), name)
		if typeof(value) != TYPE_RID and typeof(value) != TYPE_OBJECT and value != null:
			values[name] = var_to_str(value)
	return values

func _ready() -> void:
	var names := PackedStringArray()
	for each in ${JSON.stringify(TEXT_CASES)}:
		var code: String = await text_of(each)
		for name in uniform_names(code):
			if not names.has(name):
				names.append(name)
		print("${LINE_PREFIX}", JSON.stringify({"kind": "text", "case": each, "code": code}))
	for case in ${JSON.stringify(PARAMETER_CASES)}:
		var properties := properties_of(case)
		var material := ParticleProcessMaterial.new()
		for property in properties:
			material.set(property, str_to_var(properties[property]))
		var values := parameters_of(material, names)
		print("${LINE_PREFIX}", JSON.stringify({"kind": "parameters", "case": case.name, "properties": properties, "values": values}))
	print("${LINE_PREFIX}", JSON.stringify({"kind": "version", "godot": Engine.get_version_info().string}))
	get_tree().quit()
`;

/** The record of Godot's output: its version, each text case with its code, each parameter case. */
export function parseParticleProcessMaterialOutput(stdout) {
  const lines = stdout
    .split('\n')
    .filter((line) => line.startsWith(LINE_PREFIX))
    .map((line) => JSON.parse(line.slice(LINE_PREFIX.length)));
  const ofKind = (kind) => lines.filter((line) => line.kind === kind);
  const [version] = ofKind('version');
  if (!version) throw new Error(`expected Godot's version line in its output, got:\n${stdout}`);
  return {
    godot: version.godot,
    texts: ofKind('text').map((line) => ({ properties: line.case, code: line.code })),
    parameters: ofKind('parameters').map(({ case: name, properties, values }) => ({
      name,
      properties,
      values,
    })),
  };
}

/** Each text with Godot's compile verdict. */
async function withVerdicts(record) {
  const { verdicts } = await godotVerdicts(record.texts.map((each) => each.code));
  return {
    ...record,
    texts: record.texts.map((each, i) => ({ ...each, verdict: verdictText(verdicts[i]) })),
  };
}

async function main() {
  const parsed = parseParticleProcessMaterialOutput(await runGodotScript(SCRIPT, {}));
  requireGodotVersion(parsed.godot);
  const record = await withVerdicts(parsed);
  const outputs = [[PARTICLE_PROCESS_MATERIALS_FILE, `${JSON.stringify(record, null, 1)}\n`]];
  const summary = `${record.texts.length} texts, ${record.parameters.length} parameter sets`;
  const tool = { tool: 'godot:particle-process-materials', summary };
  if (process.argv.includes('--check'))
    checkGenerated(outputs, { ...tool, command: 'pnpm godot:particle-process-materials' });
  else writeGenerated(outputs, tool);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
