import type { OverrideLayer } from '../../../../core/NodeRegistry.js';
import { TAU } from '../../../../godot/math/math.js';
import { isZeroApproxf } from '../../../../godot/math/realMath.js';
import { VECTOR3_ZERO } from '../../../../godot/math/vector.js';
import { Vector3Axis } from '../../../../godot/math/vector3Axis.js';
import { BoneAxis, OriginFrom } from '../../../../godot/scene/skeletonModifier.js';
import { EaseType, TransitionType } from '../../../../godot/scene/tween.js';
import { fileInt32Argument } from '../../../../godot/variant/variantParser.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';
import type { ParsedHeading } from '../../../../parser/utils.js';
import {
  boolArgument,
  floatArgument,
  nodePathLeaf,
  stringLeaf,
  vector3Leaf,
} from '../shared/modifierSettings.js';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser.js';
import type { LookAtModifier3DProperties } from './types.js';

function intArgument(raw: string | undefined, fallback: number): number {
  return raw === undefined ? fallback : (fileInt32Argument(raw) ?? fallback);
}

// look_at_modifier_3d.h:47-87
export function parseLookAtModifier3D(
  heading: ParsedHeading,
  properties: Record<string, string>,
  override?: OverrideLayer<LookAtModifier3DProperties>
): LookAtModifier3DProperties {
  let duration = override?.held.duration ?? 0;
  let targetNode = override?.held.targetNode ?? '';
  let transitionStarted = override?.held.transitionStarted ?? false;
  // look_at_modifier_3d.cpp:156-161,233-241,784-790
  for (const [key, value] of propertyWrites(override?.written ?? properties)) {
    if (key === 'duration') {
      duration = floatArgument(value, duration, 'LookAtModifier3D duration');
      if (isZeroApproxf(duration)) transitionStarted = false;
    } else if (key === 'target_node') {
      const target = nodePathLeaf(value, targetNode);
      if (target !== targetNode && !isZeroApproxf(duration)) transitionStarted = true;
      targetNode = target;
    }
  }
  return {
    ...parseSkeletonModifier3D(heading, properties),
    targetNode,
    boneName: stringLeaf(properties.bone_name ?? '""'),
    bone: intArgument(properties.bone, -1),
    forwardAxis: intArgument(properties.forward_axis, BoneAxis.PLUS_Z),
    primaryRotationAxis: intArgument(properties.primary_rotation_axis, Vector3Axis.Y),
    useSecondaryRotation: boolArgument(properties.use_secondary_rotation, true),
    relative: boolArgument(properties.relative, false),
    originFrom: intArgument(properties.origin_from, OriginFrom.SELF),
    originBoneName: stringLeaf(properties.origin_bone_name ?? '""'),
    originBone: intArgument(properties.origin_bone, -1),
    originExternalNode: nodePathLeaf(properties.origin_external_node ?? '""', ''),
    originOffset: vector3Leaf(properties.origin_offset, VECTOR3_ZERO),
    originSafeMargin: floatArgument(
      properties.origin_safe_margin,
      0.1,
      'LookAtModifier3D origin_safe_margin'
    ),
    duration,
    transitionStarted,
    transitionType: intArgument(properties.transition_type, TransitionType.LINEAR),
    easeType: intArgument(properties.ease_type, EaseType.IN),
    useAngleLimitation: boolArgument(properties.use_angle_limitation, false),
    symmetryLimitation: boolArgument(properties.symmetry_limitation, true),
    primary: {
      limitAngle: floatArgument(properties.primary_limit_angle, TAU, 'LookAtModifier3D primary_limit_angle'),
      dampThreshold: floatArgument(
        properties.primary_damp_threshold,
        1,
        'LookAtModifier3D primary_damp_threshold'
      ),
      positiveLimitAngle: floatArgument(
        properties.primary_positive_limit_angle,
        Math.PI,
        'LookAtModifier3D primary_positive_limit_angle'
      ),
      positiveDampThreshold: floatArgument(
        properties.primary_positive_damp_threshold,
        1,
        'LookAtModifier3D primary_positive_damp_threshold'
      ),
      negativeLimitAngle: floatArgument(
        properties.primary_negative_limit_angle,
        Math.PI,
        'LookAtModifier3D primary_negative_limit_angle'
      ),
      negativeDampThreshold: floatArgument(
        properties.primary_negative_damp_threshold,
        1,
        'LookAtModifier3D primary_negative_damp_threshold'
      ),
    },
    secondary: {
      limitAngle: floatArgument(
        properties.secondary_limit_angle,
        TAU,
        'LookAtModifier3D secondary_limit_angle'
      ),
      dampThreshold: floatArgument(
        properties.secondary_damp_threshold,
        1,
        'LookAtModifier3D secondary_damp_threshold'
      ),
      positiveLimitAngle: floatArgument(
        properties.secondary_positive_limit_angle,
        Math.PI,
        'LookAtModifier3D secondary_positive_limit_angle'
      ),
      positiveDampThreshold: floatArgument(
        properties.secondary_positive_damp_threshold,
        1,
        'LookAtModifier3D secondary_positive_damp_threshold'
      ),
      negativeLimitAngle: floatArgument(
        properties.secondary_negative_limit_angle,
        Math.PI,
        'LookAtModifier3D secondary_negative_limit_angle'
      ),
      negativeDampThreshold: floatArgument(
        properties.secondary_negative_damp_threshold,
        1,
        'LookAtModifier3D secondary_negative_damp_threshold'
      ),
    },
  };
}
