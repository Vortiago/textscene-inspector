/** The prefix of a node's value of one of its materials' `instance` uniforms. */
export const INSTANCE_SHADER_PREFIX = 'instance_shader_parameters/';

/** A GeometryInstance3D also accepts this spelling (visual_instance_3d.cpp:301). */
export const LEGACY_3D_PREFIX = 'shader_uniforms/';

/** A node with no instance uniform values: one object, so an effect on the values runs once. */
export const NO_INSTANCE_VALUES: Readonly<Record<string, string>> = Object.freeze({});

/** Each `instance_shader_parameters/<name>` value's text by uniform name, `legacy` spellings too. */
export function instanceShaderParameters(
  properties: Readonly<Record<string, string>>,
  legacy?: string
): Readonly<Record<string, string>> {
  let values: Record<string, string> | undefined;
  for (const key in properties) {
    if (!Object.hasOwn(properties, key)) continue;
    let prefix = INSTANCE_SHADER_PREFIX;
    if (!key.startsWith(prefix)) {
      if (!legacy || !key.startsWith(legacy)) continue;
      prefix = legacy;
    }
    values ??= Object.create(null) as Record<string, string>;
    values[key.slice(prefix.length)] = properties[key]!;
  }
  return values ?? NO_INSTANCE_VALUES;
}
