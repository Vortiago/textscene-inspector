/** The prefix of a node's value of one of its materials' `instance` uniforms. */
export const INSTANCE_SHADER_PREFIX = 'instance_shader_parameters/';

/** A node with no instance uniform values: one object, so an effect on the values runs once. */
export const NO_INSTANCE_VALUES: Readonly<Record<string, string>> = Object.freeze({});

/** Each instance value's text by name. Only a GeometryInstance3D supplies a property remapping. */
export function instanceShaderParameters(
  properties: Readonly<Record<string, string>>,
  remap?: (key: string) => string
): Readonly<Record<string, string>> {
  let values: Record<string, string> | undefined;
  for (const key in properties) {
    if (!Object.hasOwn(properties, key)) continue;
    const mapped = remap ? remap(key) : key;
    if (!mapped.startsWith(INSTANCE_SHADER_PREFIX)) continue;
    values ??= Object.create(null) as Record<string, string>;
    values[mapped.slice(INSTANCE_SHADER_PREFIX.length)] = properties[key]!;
  }
  return values ?? NO_INSTANCE_VALUES;
}
