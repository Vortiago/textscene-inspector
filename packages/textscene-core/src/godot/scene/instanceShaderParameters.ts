/** The prefix of a node's value of one of its materials' `instance` uniforms. */
export const INSTANCE_SHADER_PREFIX = 'instance_shader_parameters/';

/** A GeometryInstance3D also accepts this spelling (visual_instance_3d.cpp:301). */
export const LEGACY_3D_PREFIX = 'shader_uniforms/';

/** A node with no instance uniform values: one object, so an effect on the values runs once. */
export const NO_INSTANCE_VALUES: Readonly<Record<string, string>> = Object.freeze({});

/** GeometryInstance3D replaces every occurrence. CanvasItem trims once (visual_instance_3d.cpp:301). */
export function geometryInstanceProperty(key: string): string {
  if (key.startsWith(LEGACY_3D_PREFIX)) key = key.replaceAll(LEGACY_3D_PREFIX, INSTANCE_SHADER_PREFIX);
  if (
    !key.startsWith(INSTANCE_SHADER_PREFIX) ||
    !key.includes(INSTANCE_SHADER_PREFIX, INSTANCE_SHADER_PREFIX.length)
  )
    return key;
  return INSTANCE_SHADER_PREFIX + key.replaceAll(INSTANCE_SHADER_PREFIX, '');
}

/** Each `instance_shader_parameters/<name>` value's text by uniform name, `legacy` spellings too. */
export function instanceShaderParameters(
  properties: Readonly<Record<string, string>>,
  legacy?: typeof LEGACY_3D_PREFIX
): Readonly<Record<string, string>> {
  let values: Record<string, string> | undefined;
  for (const key in properties) {
    if (!Object.hasOwn(properties, key)) continue;
    if (!key.startsWith(INSTANCE_SHADER_PREFIX) && !(legacy && key.startsWith(legacy))) continue;
    const mapped = legacy ? geometryInstanceProperty(key) : key;
    values ??= Object.create(null) as Record<string, string>;
    values[mapped.slice(INSTANCE_SHADER_PREFIX.length)] = properties[key]!;
  }
  return values ?? NO_INSTANCE_VALUES;
}
