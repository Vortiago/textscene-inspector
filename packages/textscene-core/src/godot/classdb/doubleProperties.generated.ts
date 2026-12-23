/**
 * The Node and Resource properties whose setter takes a `double`, from Godot 4.6.3.stable.fedora.7d41c59c4's
 * `--dump-extension-api`. Every other float setter takes a 32-bit `float` or `real_t`.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 */

export const DOUBLE_PROPERTIES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  "AnimationNodeAnimation": [
    "start_offset",
    "timeline_length",
  ],
  "AnimationNodeOneShot": [
    "autorestart_delay",
    "autorestart_random_delay",
    "fadein_time",
    "fadeout_time",
  ],
  "AnimationNodeTransition": [
    "xfade_time",
  ],
  "AnimationPlayer": [
    "playback_auto_capture_duration",
    "playback_default_blend_time",
  ],
  "AudioStreamMP3": [
    "bpm",
    "loop_offset",
  ],
  "AudioStreamOggVorbis": [
    "bpm",
    "loop_offset",
  ],
  "CPUParticles2D": [
    "lifetime",
    "lifetime_randomness",
    "preprocess",
    "speed_scale",
  ],
  "CPUParticles3D": [
    "lifetime",
    "lifetime_randomness",
    "preprocess",
    "speed_scale",
  ],
  "GLTFState": [
    "bake_fps",
  ],
  "GPUParticles2D": [
    "lifetime",
    "preprocess",
    "speed_scale",
    "trail_lifetime",
  ],
  "GPUParticles3D": [
    "lifetime",
    "preprocess",
    "speed_scale",
    "trail_lifetime",
  ],
  "HTTPRequest": [
    "timeout",
  ],
  "IterateIK3D": [
    "angular_delta_limit",
    "min_distance",
  ],
  "LimitAngularVelocityModifier3D": [
    "max_angular_velocity",
  ],
  "MultiplayerSynchronizer": [
    "delta_interval",
    "replication_interval",
  ],
  "ParticleProcessMaterial": [
    "inherit_velocity_ratio",
    "lifetime_randomness",
    "sub_emitter_frequency",
  ],
  "Range": [
    "max_value",
    "min_value",
    "page",
    "ratio",
    "step",
    "value",
  ],
  "SpinBox": [
    "custom_arrow_step",
  ],
  "TextEdit": [
    "scroll_vertical",
  ],
  "Timer": [
    "wait_time",
  ],
  "VideoStreamPlayer": [
    "stream_position",
  ],
});
