/**
 * 3D leaf slices: the grid, the sprites, the collision and navigation nodes,
 * the CSG shapes and the `GeometryInstance3D` tier they inherit from.
 */

import type { AsymmetryEntry } from './types.js';

const AXES = ['x', 'y', 'z'];

/** Each key with `<axis>` written out for X, Y and Z, since a 6DOF joint repeats its groups per axis. */
function perAxis(keys: readonly string[]): string[] {
  return keys.flatMap((key) => AXES.map((axis) => key.replace('<axis>', axis)));
}

export const nodes3dAsymmetries: Readonly<Record<string, AsymmetryEntry>> = {
  GridMap: {
    linterOnly: [
      // Physics and navigation built from the cells, plus the octree
      // partitioning size. None of them decide what is drawn where.
      'bake_navigation',
      'cell_octant_size',
      'collision_layer',
      'collision_mask',
      'collision_priority',
      'physics_material',
    ],
    reason:
      'data is a packed cell dictionary decoded by a bespoke helper (extractCells), and baked_meshes draw in place of the cells (grid_map.cpp:688). The physics/navigation/octant keys never reach a frame.',
  },

  Skeleton3D: {
    linterOnly: [
      // A wildcard validator. `readBones` reads it in a loop over Object.keys, which the
      // properties.X scrape cannot see.
      'bones/*',
      // Physics bones and the modifier schedule never move a frozen frame.
      'animate_physical_bones',
      'modifier_callback_mode_process',
    ],
    reason:
      'The bone table is read through readBones, a loop over the bones/<index>/<leaf> keys. The other two keys shape physics and modifier timing, not the rest or the pose.',
  },

  BoneConstraint3D: {
    linterOnly: ['settings/#/*'],
    reason:
      'The settings table is read through readConstraintSettings, a loop over the settings/<index>/<leaf> keys, which the properties.X scrape cannot see.',
  },

  AimModifier3D: {
    linterOnly: ['setting_count'],
    reason: 'readConstraintSettings handles setting_count through the ordered property writes.',
  },

  TwoBoneIK3D: {
    linterOnly: ['setting_count', 'settings/*'],
    reason: 'readModifierSettings reads setting_count and nested settings in file order.',
  },

  ConvertTransformModifier3D: {
    linterOnly: ['setting_count', 'settings/*'],
    reason: 'readConstraintSettings routes the flat and nested leaves through the ordered property writes.',
  },

  CopyTransformModifier3D: {
    linterOnly: ['setting_count', 'settings/#/*'],
    reason:
      'The settings table is read through readConstraintSettings, a loop over setting_count and the settings/<index>/<leaf> keys, which the properties.X scrape cannot see.',
  },

  // Navigation regions draw a translucent navmesh overlay here, mirroring the
  // editor's debug view, so the two keys that gate Godot's own debug draw are
  // gaps rather than scope. The costs and layers are pathfinding inputs that
  // never reach a frame in either.
  NavigationRegion3D: {
    linterOnly: ['navigation_layers', 'enter_cost', 'travel_cost'],
    renderGap: ['enabled', 'use_edge_connections'],
    reason:
      'enabled and use_edge_connections gate the navmesh and edge-connection debug draw this previewer mirrors; the layer mask and the two costs only steer pathfinding.',
  },

  Path3D: {
    renderGap: [
      // The curve gizmo's colour. This repo draws that gizmo (ADR-0056), the
      // editor plugin reads this property for it, and Path3D.tsx hardcodes white.
      'debug_custom_color',
    ],
    reason:
      'debug_custom_color tints the curve gizmo the editor draws and this previewer reproduces; the component hardcodes its colour instead.',
  },

  SpringArm3D: {
    renderGap: [
      // The arm's shape cast: the shape, the layers it hits and the margin it
      // stops short by decide where Godot places each child
      // (spring_arm_3d.cpp:141-193), and the previewer does not run that drive.
      'collision_mask',
      'margin',
      'shape',
    ],
    reason:
      'The cast moves the children along the arm (ADR-0045), so these keys change a frozen frame; only spring_length, which the length gizmo draws, is read.',
  },

  Joint3D: {
    linterOnly: ['solver_priority', 'exclude_nodes_from_collision'],
    reason:
      'Both steer the joint simulation (ADR-0005), which the previewer does not run; the gizmo reads only node_a and node_b.',
  },

  ConeTwistJoint3D: {
    linterOnly: ['bias', 'relaxation', 'softness'],
    reason:
      'The solver parameters change how a running game moves the bodies (ADR-0005); the gizmo reads only the two spans.',
  },

  HingeJoint3D: {
    linterOnly: [
      'params/bias',
      'angular_limit/bias',
      'angular_limit/softness',
      'angular_limit/relaxation',
      'motor/enable',
      'motor/target_velocity',
      'motor/max_impulse',
    ],
    reason:
      'The solver parameters and the motor change how a running game moves the bodies (ADR-0005); the gizmo reads only the limit, its two angles and the bodies.',
  },

  SliderJoint3D: {
    linterOnly: [
      'linear_limit/softness',
      'linear_limit/restitution',
      'linear_limit/damping',
      'linear_motion/softness',
      'linear_motion/restitution',
      'linear_motion/damping',
      'linear_ortho/softness',
      'linear_ortho/restitution',
      'linear_ortho/damping',
      'angular_limit/softness',
      'angular_limit/restitution',
      'angular_limit/damping',
      'angular_motion/softness',
      'angular_motion/restitution',
      'angular_motion/damping',
      'angular_ortho/softness',
      'angular_ortho/restitution',
      'angular_ortho/damping',
    ],
    reason:
      'The solver parameters change how a running game moves the bodies (ADR-0005); the gizmo reads only the linear and angular limits.',
  },

  PhysicalBone3D: {
    linterOnly: [
      ...perAxis(['axis_lock_angular_<axis>', 'axis_lock_linear_<axis>']),
      'collision_layer',
      'collision_mask',
      'collision_priority',
      'disable_mode',
      'input_capture_on_drag',
      'input_ray_pickable',
      'mass',
      'friction',
      'bounce',
      'gravity_scale',
      'custom_integrator',
      'linear_damp_mode',
      'linear_damp',
      'angular_damp_mode',
      'angular_damp',
      'linear_velocity',
      'angular_velocity',
      'can_sleep',
      'joint_constraints/*',
    ],
    reason:
      'The gizmo reads spans and limits through a dynamic joint_constraints/ prefix. The other constraints, axis locks, collisions, input and body dynamics affect only the running game (ADR-0005).',
  },

  Generic6DOFJoint3D: {
    parserOnly: perAxis([
      'linear_limit_<axis>/enabled',
      'linear_limit_<axis>/upper_distance',
      'linear_limit_<axis>/lower_distance',
      'angular_limit_<axis>/enabled',
    ]),
    linterOnly: perAxis([
      'linear_limit_<axis>/*',
      'linear_limit_<axis>/softness',
      'linear_limit_<axis>/restitution',
      'linear_limit_<axis>/damping',
      'linear_motor_<axis>/*',
      'linear_spring_<axis>/*',
      'angular_limit_<axis>/*',
      'angular_limit_<axis>/softness',
      'angular_limit_<axis>/restitution',
      'angular_limit_<axis>/damping',
      'angular_motor_<axis>/*',
      'angular_spring_<axis>/*',
      'angular_spring_<axis>/equilibrium_point',
    ]),
    reason:
      'The group wildcard validates the limit keys the parser reads, since the registry holds an exact key only for a bounded leaf. The motors, springs and solver parameters change how a running game moves the bodies (ADR-0005); the gizmo reads only the limits and the bodies.',
  },

  RayCast3D: {
    linterOnly: [
      // The runtime ray's physics: none decides what the editor gizmo draws.
      'collide_with_areas',
      'collide_with_bodies',
      'collision_mask',
      'exclude_parent',
      'hit_back_faces',
      'hit_from_inside',
    ],
    reason:
      'The gizmo reads enabled, target_position, debug_shape_thickness and debug_shape_custom_color; the physics keys drive the ray at runtime alone.',
  },

  ShapeCast3D: {
    linterOnly: [
      // The runtime sweep's physics: none decides what the editor gizmo draws.
      'collide_with_areas',
      'collide_with_bodies',
      'collision_mask',
      'exclude_parent',
      'margin',
      'max_results',
    ],
    reason:
      'The gizmo reads enabled, shape, target_position and debug_shape_custom_color; the sweep parameters drive the cast at runtime alone.',
  },

  Camera3D: {
    renderGap: ['compositor'],
    reason: 'A camera can run a Compositor stack, and the previewer runs none.',
  },

  WorldEnvironment: {
    renderGap: [
      // The scene-wide post-process stack, the twin of Camera3D.compositor and
      // bound from the identical PropertyInfo.
      'compositor',
    ],
    reason:
      'compositor is the scene-wide post-process stack, declared identically to Camera3D.compositor and unimplemented in the same way.',
  },

  CollisionShape3D: {
    renderGap: [
      // Filled or wireframe on the gizmo whose `debug_color` `parser.ts` reads.
      // Godot's runtime frame has collision debug draw off, but this previewer
      // draws the gizmo, so the flag is a gap.
      'debug_fill',
    ],
    reason:
      'CollisionShape3D.debug_fill switches the collision gizmo between filled and wireframe; the parser reads debug_color for that same gizmo but not this.',
  },

  NavigationAgent3D: {
    linterOnly: [
      // Pathfinding and avoidance state handed to NavigationServer3D, run
      // against a live navigation map the previewer does not simulate, and the
      // `debug_*` set behind DEBUG_ENABLED and the navigation-debug flag (ADR-0056).
      'avoidance_priority',
      'debug_enabled',
      'debug_path_custom_color',
      'debug_path_custom_point_size',
      'debug_use_custom',
      'keep_y_velocity',
      'neighbor_distance',
      'path_height_offset',
      'path_max_distance',
      'path_metadata_flags',
      'path_postprocessing',
      'path_return_max_length',
      'path_return_max_radius',
      'path_search_max_distance',
      'path_search_max_polygons',
      'pathfinding_algorithm',
      'simplify_epsilon',
      'simplify_path',
      'time_horizon_agents',
      'time_horizon_obstacles',
      'use_3d_avoidance',
      'velocity',
    ],
    reason:
      "NavigationAgent3D's pathfinding and avoidance parameters are simulation inputs to NavigationServer3D, and its debug_* set draws only under DEBUG_ENABLED; neither changes a still frame, so parser.ts reads none of them.",
  },

  NavigationObstacle3D: {
    linterOnly: [
      // `velocity` feeds avoidance state, and `vertices` shapes the avoidance
      // region and carves the navigation mesh. The static obstacle's debug draw
      // (navigation_obstacle_3d.cpp:632) needs DEBUG_ENABLED and the avoidance flag.
      'velocity',
      'vertices',
    ],
    reason:
      "NavigationObstacle3D's velocity and vertices are avoidance-simulation and nav-mesh-carving inputs, drawn only under the debug flags, so parser.ts reads neither.",
  },

  // CSGShape3D validates for all seven CSG nodes and has no parser of its own.
  CSGShape3D: {
    linterOnly: [
      // Physics only: no frozen frame changes with them.
      'use_collision',
      'collision_layer',
      'collision_mask',
      'collision_priority',
    ],
    renderGap: [
      // csg_shape.cpp:692-694 skips MikkTSpace when false, so a normal-mapped
      // material shades a CSG mesh differently. The previewer always derives
      // tangents.
      'calculate_tangents',
    ],
    reason:
      'The CSG base has no parser; the collision keys drive physics only, and calculate_tangents = false changes normal-mapped shading the previewer does not reproduce.',
  },

  // A transform-only slice whose parser reads the instance state every drawn
  // leaf shares, its visibility range, custom_aabb, material_override and
  // material_overlay included, so one entry covers every leaf. The rest tune
  // baking, culling and draw order.
  GeometryInstance3D: {
    linterOnly: [
      'gi_lightmap_texel_scale',
      'lod_bias',
      'extra_cull_margin',
      'ignore_occlusion_culling',
      'sorting_offset',
      'sorting_use_aabb_center',
      // The parser reads it in a loop over Object.keys, which the scrape cannot see.
      'instance_shader_parameters/*',
    ],
    reason:
      'The geometry base parser reads only the instance state its drawn leaves share, the bake, cull and draw-order settings are ones a static preview cannot honour, and the parser reads instance_shader_parameters through a loop the scrape cannot match.',
  },
};
