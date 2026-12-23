/**
 * The Node and Resource properties whose setter takes another integer width than int32, from Godot 4.6.3.stable.fedora.7d41c59c4's
 * `--dump-extension-api`. A `BitField<T>` keeps the 32 bits of its enum.
 * AUTO-GENERATED - Do not edit manually. Run: pnpm nodes:base-types
 */

export const INT_WIDTHS: Readonly<Record<string, Readonly<Record<string, 'uint32' | 'int64'>>>> = Object.freeze({
  "AudioStreamPlayer2D": {
    "area_mask": "uint32",
  },
  "AudioStreamPlayer3D": {
    "area_mask": "uint32",
  },
  "BaseButton": {
    "button_mask": "uint32",
  },
  "Button": {
    "autowrap_trim_flags": "uint32",
  },
  "Camera3D": {
    "cull_mask": "uint32",
  },
  "CanvasItem": {
    "visibility_layer": "uint32",
  },
  "CharacterBody2D": {
    "platform_floor_layers": "uint32",
    "platform_wall_layers": "uint32",
  },
  "CharacterBody3D": {
    "platform_floor_layers": "uint32",
    "platform_wall_layers": "uint32",
  },
  "CollisionObject2D": {
    "collision_layer": "uint32",
    "collision_mask": "uint32",
  },
  "CollisionObject3D": {
    "collision_layer": "uint32",
    "collision_mask": "uint32",
  },
  "Control": {
    "size_flags_horizontal": "uint32",
    "size_flags_vertical": "uint32",
  },
  "CPUParticles2D": {
    "seed": "uint32",
  },
  "CPUParticles3D": {
    "seed": "uint32",
  },
  "CSGShape3D": {
    "collision_layer": "uint32",
    "collision_mask": "uint32",
  },
  "Decal": {
    "cull_mask": "uint32",
  },
  "EditorDock": {
    "available_layouts": "uint32",
  },
  "FontFile": {
    "font_style": "uint32",
  },
  "GLTFAccessor": {
    "byte_offset": "int64",
    "count": "int64",
    "sparse_count": "int64",
    "sparse_indices_byte_offset": "int64",
    "sparse_values_byte_offset": "int64",
  },
  "GLTFBufferView": {
    "byte_length": "int64",
    "byte_offset": "int64",
    "byte_stride": "int64",
  },
  "GPUParticles2D": {
    "seed": "uint32",
  },
  "GPUParticles3D": {
    "seed": "uint32",
  },
  "GPUParticlesAttractor3D": {
    "cull_mask": "uint32",
  },
  "GPUParticlesCollision3D": {
    "cull_mask": "uint32",
  },
  "GPUParticlesCollisionHeightField3D": {
    "heightfield_mask": "uint32",
  },
  "GPUParticlesCollisionSDF3D": {
    "bake_mask": "uint32",
  },
  "GridMap": {
    "collision_layer": "uint32",
    "collision_mask": "uint32",
  },
  "ImporterMeshInstance3D": {
    "layer_mask": "uint32",
  },
  "InputEventFromWindow": {
    "window_id": "int64",
  },
  "InputEventMouse": {
    "button_mask": "uint32",
  },
  "Label": {
    "autowrap_trim_flags": "uint32",
    "justification_flags": "uint32",
  },
  "Label3D": {
    "autowrap_trim_flags": "uint32",
    "justification_flags": "uint32",
  },
  "Light3D": {
    "light_cull_mask": "uint32",
    "shadow_caster_mask": "uint32",
  },
  "MultiplayerSpawner": {
    "spawn_limit": "uint32",
  },
  "NavigationAgent2D": {
    "avoidance_layers": "uint32",
    "avoidance_mask": "uint32",
    "navigation_layers": "uint32",
    "path_metadata_flags": "uint32",
  },
  "NavigationAgent3D": {
    "avoidance_layers": "uint32",
    "avoidance_mask": "uint32",
    "navigation_layers": "uint32",
    "path_metadata_flags": "uint32",
  },
  "NavigationLink2D": {
    "navigation_layers": "uint32",
  },
  "NavigationLink3D": {
    "navigation_layers": "uint32",
  },
  "NavigationMesh": {
    "geometry_collision_mask": "uint32",
  },
  "NavigationObstacle2D": {
    "avoidance_layers": "uint32",
  },
  "NavigationObstacle3D": {
    "avoidance_layers": "uint32",
  },
  "NavigationPolygon": {
    "parsed_collision_mask": "uint32",
  },
  "NavigationRegion2D": {
    "navigation_layers": "uint32",
  },
  "NavigationRegion3D": {
    "navigation_layers": "uint32",
  },
  "Node": {
    "process_thread_messages": "uint32",
  },
  "OccluderInstance3D": {
    "bake_mask": "uint32",
  },
  "OpenXRCompositionLayerCylinder": {
    "fallback_segments": "uint32",
  },
  "OpenXRCompositionLayerEquirect": {
    "fallback_segments": "uint32",
  },
  "OpenXRHapticVibration": {
    "duration": "int64",
  },
  "RayCast2D": {
    "collision_mask": "uint32",
  },
  "RayCast3D": {
    "collision_mask": "uint32",
  },
  "ReflectionProbe": {
    "cull_mask": "uint32",
    "reflection_mask": "uint32",
  },
  "RetargetModifier3D": {
    "enable": "uint32",
  },
  "RichTextLabel": {
    "autowrap_trim_flags": "uint32",
    "justification_flags": "uint32",
  },
  "ShapeCast2D": {
    "collision_mask": "uint32",
  },
  "ShapeCast3D": {
    "collision_mask": "uint32",
  },
  "SoftBody3D": {
    "collision_layer": "uint32",
    "collision_mask": "uint32",
  },
  "SpringArm3D": {
    "collision_mask": "uint32",
  },
  "TextMesh": {
    "justification_flags": "uint32",
  },
  "Viewport": {
    "canvas_cull_mask": "uint32",
  },
  "VisualInstance3D": {
    "layers": "uint32",
  },
  "XRBodyModifier3D": {
    "body_update": "uint32",
  },
});
