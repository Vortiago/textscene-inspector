/** The prefix of a node's value of one of its materials' `instance` uniforms. */
const PREFIX = 'instance_shader_parameters/';

/** The spelling a GeometryInstance3D also reads as `PREFIX` (`visual_instance_3d.cpp:301`). */
export const LEGACY_3D_PREFIX = 'shader_uniforms/';

/** A node with no instance uniform values: one object, so an effect on the values runs once. */
export const NO_INSTANCE_VALUES: Readonly<Record<string, string>> = Object.freeze({});

/** Each `instance_shader_parameters/<name>` value's text by uniform name, `legacy` spellings too. */
export function instanceShaderParameters(
  properties: Readonly<Record<string, string>>,
  legacy?: string
): Readonly<Record<string, string>> {
  const prefixes = legacy ? [PREFIX, legacy] : [PREFIX];
  const values: Record<string, string> = {};
  for (const [key, text] of Object.entries(properties)) {
    const prefix = prefixes.find((candidate) => key.startsWith(candidate));
    if (prefix) values[key.slice(prefix.length)] = text;
  }
  return values;
}
