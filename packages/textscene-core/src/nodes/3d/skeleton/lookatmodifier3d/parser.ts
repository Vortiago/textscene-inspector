import type { OverrideLayer } from '../../../../core/NodeRegistry.js';
import { TAU } from '../../../../godot/math/math.js';
import { isZeroApproxf } from '../../../../godot/math/realMath.js';
import { VECTOR3_ZERO } from '../../../../godot/math/vector.js';
import { Vector3Axis } from '../../../../godot/math/vector3Axis.js';
import { BoneAxis, OriginFrom } from '../../../../godot/scene/skeletonModifier.js';
import { EaseType, TransitionType } from '../../../../godot/scene/tween.js';
import { propertyWrites } from '../../../../parser/overridePropertyWrites.js';
import type { ParsedHeading } from '../../../../parser/utils.js';
import { boolOr, intOr, realOr, realVec3Or } from '../../../../parser/valueParsers.js';
import { nodePathLeaf, stringLeaf } from '../shared/modifierSettings.js';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser.js';
import type { LookAtModifier3DProperties } from './types.js';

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
      duration = realOr(value, duration, 'LookAtModifier3D duration');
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
    bone: intOr(properties.bone, -1, 'LookAtModifier3D bone'),
    forwardAxis: intOr(properties.forward_axis, BoneAxis.PLUS_Z, 'LookAtModifier3D forward_axis'),
    primaryRotationAxis: intOr(
      properties.primary_rotation_axis,
      Vector3Axis.Y,
      'LookAtModifier3D primary_rotation_axis'
    ),
    useSecondaryRotation: boolOr(
      properties.use_secondary_rotation,
      true,
      'LookAtModifier3D use_secondary_rotation'
    ),
    relative: boolOr(properties.relative, false, 'LookAtModifier3D relative'),
    originFrom: intOr(properties.origin_from, OriginFrom.SELF, 'LookAtModifier3D origin_from'),
    originBoneName: stringLeaf(properties.origin_bone_name ?? '""'),
    originBone: intOr(properties.origin_bone, -1, 'LookAtModifier3D origin_bone'),
    originExternalNode: nodePathLeaf(properties.origin_external_node ?? '""', ''),
    originOffset: realVec3Or(properties.origin_offset, VECTOR3_ZERO, 'LookAtModifier3D origin_offset'),
    originSafeMargin: realOr(properties.origin_safe_margin, 0.1, 'LookAtModifier3D origin_safe_margin'),
    duration,
    transitionStarted,
    transitionType: intOr(
      properties.transition_type,
      TransitionType.LINEAR,
      'LookAtModifier3D transition_type'
    ),
    easeType: intOr(properties.ease_type, EaseType.IN, 'LookAtModifier3D ease_type'),
    useAngleLimitation: boolOr(
      properties.use_angle_limitation,
      false,
      'LookAtModifier3D use_angle_limitation'
    ),
    symmetryLimitation: boolOr(properties.symmetry_limitation, true, 'LookAtModifier3D symmetry_limitation'),
    primary: {
      limitAngle: realOr(properties.primary_limit_angle, TAU, 'LookAtModifier3D primary_limit_angle'),
      dampThreshold: realOr(properties.primary_damp_threshold, 1, 'LookAtModifier3D primary_damp_threshold'),
      positiveLimitAngle: realOr(
        properties.primary_positive_limit_angle,
        Math.PI,
        'LookAtModifier3D primary_positive_limit_angle'
      ),
      positiveDampThreshold: realOr(
        properties.primary_positive_damp_threshold,
        1,
        'LookAtModifier3D primary_positive_damp_threshold'
      ),
      negativeLimitAngle: realOr(
        properties.primary_negative_limit_angle,
        Math.PI,
        'LookAtModifier3D primary_negative_limit_angle'
      ),
      negativeDampThreshold: realOr(
        properties.primary_negative_damp_threshold,
        1,
        'LookAtModifier3D primary_negative_damp_threshold'
      ),
    },
    secondary: {
      limitAngle: realOr(properties.secondary_limit_angle, TAU, 'LookAtModifier3D secondary_limit_angle'),
      dampThreshold: realOr(
        properties.secondary_damp_threshold,
        1,
        'LookAtModifier3D secondary_damp_threshold'
      ),
      positiveLimitAngle: realOr(
        properties.secondary_positive_limit_angle,
        Math.PI,
        'LookAtModifier3D secondary_positive_limit_angle'
      ),
      positiveDampThreshold: realOr(
        properties.secondary_positive_damp_threshold,
        1,
        'LookAtModifier3D secondary_positive_damp_threshold'
      ),
      negativeLimitAngle: realOr(
        properties.secondary_negative_limit_angle,
        Math.PI,
        'LookAtModifier3D secondary_negative_limit_angle'
      ),
      negativeDampThreshold: realOr(
        properties.secondary_negative_damp_threshold,
        1,
        'LookAtModifier3D secondary_negative_damp_threshold'
      ),
    },
  };
}
