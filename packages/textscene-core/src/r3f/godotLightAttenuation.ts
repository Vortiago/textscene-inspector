/**
 * Godot's attenuation of an omni and a spot light in three's lighting chunks
 * (`scene_forward_lights_inc.glsl:428-435`, `:755-766`). three fades a spot light's cone with a
 * smoothstep across its penumbra, and Godot with a power of the angle from the axis.
 */

/**
 * The `penumbra` of a three `SpotLight` whose `angle` is `angle` radians, which carries Godot's cone
 * exponent, the inverse of `spot_angle_attenuation` (`light_storage.cpp:914`), to the patched chunk.
 */
export function godotConePenumbra(angle: number, angleAttenuation: number): number {
  if (angle === 0) return 0;
  const exponent = 1 / angleAttenuation;
  const cosine = Number.isFinite(exponent) ? -exponent / Math.hypot(1, exponent) : -Math.sign(exponent);
  return 1 - Math.acos(cosine) / angle;
}
