import { describe, expect, it } from 'vitest';
import { lint, lintRule } from './testing/testkit.js';
import './index.js'; // side-effect: every slice registers its validators and rules

const HEADER = '[gd_scene format=3]\n\n';
const root = (type: string, body: string) => `${HEADER}[node name="Root" type="${type}"]\n${body}\n`;
const child = (parentType: string, type: string, body: string) =>
  `${root(parentType, '')}\n[node name="Child" type="${type}" parent="."]\n${body}\n`;
const withResource = (type: string, body: string) =>
  `${HEADER}[sub_resource type="${type}" id="R"]\n${body}\n\n[node name="Root" type="Node"]\n`;

const errorsOf = (scene: string): string[] =>
  lint(scene)
    .filter(({ severity }) => severity === 'error')
    .map(({ message }) => message);

describe('a value Godot stores at the bound once it is a float32', () => {
  it.each([
    ['a box whose width stores as 0', withResource('BoxShape3D', 'size = Vector3(-1e-46, 1, 1)')],
    ['an agent radius that stores as 0', withResource('NavigationMesh', 'agent_radius = -1e-46')],
    ['a slope that stores as 90', withResource('NavigationMesh', 'agent_max_slope = 90.0000001')],
  ])('takes %s', (_case, scene) => {
    expect(errorsOf(scene)).toEqual([]);
  });

  it.each([
    ['a box width of -1e-40', withResource('BoxShape3D', 'size = Vector3(-1e-40, 1, 1)')],
    ['an agent radius of -1e-40', withResource('NavigationMesh', 'agent_radius = -1e-40')],
    ['a slope of 90.00001', withResource('NavigationMesh', 'agent_max_slope = 90.00001')],
    ['a minimum size that overflows to inf', root('Control', 'custom_minimum_size = Vector2(1e39, 10)')],
    ['a bias at the setter end, stored below it', root('LightmapGI', 'bias = 0.00001')],
    ['a spin at the setter end, stored below it', root('CSGPolygon3D', 'spin_degrees = 0.01')],
    ['a negative timeout, stored as a double', root('HTTPRequest', 'timeout = -1e-46')],
  ])('refuses %s', (_case, scene) => {
    expect(errorsOf(scene)).toHaveLength(1);
  });
});

const NARROW_SHAPE = 'one_way_collision_margin = 1e-46';
const FULL_SKEW = 'scale = Vector2(1, 2)\nradius = 1e-46';
const SCALE_RANGE = [
  'setting_count = 1',
  'settings/0/apply/transform_mode = 2',
  'settings/0/apply/range_min = -1e-46',
].join('\n');

describe('a rule that compares float slots compares what they store', () => {
  it.each([
    ['pathfollow2d-negative-progress', child('Path2D', 'PathFollow2D', 'progress = -1e-46')],
    ['pathfollow3d-negative-progress', child('Path3D', 'PathFollow3D', 'progress = -1e-46')],
    ['graphedit-zoom-min-above-max', root('GraphEdit', 'zoom_min = 1.00000001\nzoom_max = 1.0')],
    [
      'springbonecollisioncapsule3d-radius-exceeds-half-height',
      child('SpringBoneSimulator3D', 'SpringBoneCollisionCapsule3D', 'radius = 1.00000001\nheight = 2.0'),
    ],
    ['collisionshape2d-unused-one-way-margin', child('StaticBody2D', 'CollisionShape2D', NARROW_SHAPE)],
    ['navigationobstacle2d-non-uniform-global-scale', root('NavigationObstacle2D', FULL_SKEW)],
    ['converttransformmodifier3d-range-outside-mode-hint', root('ConvertTransformModifier3D', SCALE_RANGE)],
    ['rigidbody2d-scale-overridden-at-runtime', root('RigidBody2D', 'scale = Vector2(1.05, 1)')],
    [
      'rigidbody3d-scale-overridden-at-runtime',
      root('RigidBody3D', 'transform = Transform3D(1.05, 0, 0, 0, 1.05, 0, 0, 0, 1.05, 0, 0, 0)'),
    ],
  ])('keeps %s silent', (ruleName, scene) => {
    expect(lintRule(scene, ruleName)).toEqual([]);
  });

  it.each([
    [
      'camera2d-smoothing-speed-zero',
      root('Camera2D', 'position_smoothing_enabled = true\nposition_smoothing_speed = 1e-46'),
    ],
    ['camera3d-zero-depth-range', root('Camera3D', 'near = 4.0\nfar = 4.00000001')],
    [
      'geometryinstance3d-visibility-range-end-before-begin',
      root('MeshInstance3D', 'visibility_range_begin = 10.0\nvisibility_range_end = 10.0000001'),
    ],
    [
      'spotlight3d-shadow-angle-too-wide',
      root('SpotLight3D', 'shadow_enabled = true\nspot_angle = 89.9999999'),
    ],
    [
      'label-autowrap-needs-custom-minimum-size',
      child('VBoxContainer', 'Label', 'autowrap_mode = 3\ncustom_minimum_size = Vector2(1e-46, 0)'),
    ],
    [
      'navigationlink2d-coincident-endpoints',
      root('NavigationLink2D', 'start_position = Vector2(100, 0)\nend_position = Vector2(100.001, 0)'),
    ],
  ])('raises %s', (ruleName, scene) => {
    expect(lintRule(scene, ruleName)).toHaveLength(1);
  });
});
