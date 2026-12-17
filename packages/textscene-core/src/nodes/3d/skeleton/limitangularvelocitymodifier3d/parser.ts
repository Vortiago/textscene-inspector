import { TAU } from '../../../../godot/math/math.js';
import { fileInt32Argument } from '../../../../godot/variant/variantParser.js';
import type { ParsedHeading } from '../../../../parser/utils';
import { intOr } from '../../../../parser/valueParsers.js';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';
import { boolArgument, floatArgument, applyModifierWrites, stringLeaf } from '../shared/modifierSettings';
import { LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import type { LimitAngularVelocityModifier3DProperties, VelocityChain } from './types';

export function parseLimitAngularVelocityModifier3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): LimitAngularVelocityModifier3DProperties {
  // Unwritten chains have no endpoints. Even an int32-sized count needs only the written entries.
  let count = 0;
  const chains = new Map<number, VelocityChain>();
  applyModifierWrites<VelocityChain>(
    LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS,
    properties,
    {
      root_bone_name(chain, raw) {
        chain.rootBoneName = stringLeaf(raw);
      },
      root_bone(chain, raw) {
        chain.rootBone = fileInt32Argument(raw) ?? chain.rootBone;
      },
      end_bone_name(chain, raw) {
        chain.endBoneName = stringLeaf(raw);
      },
      end_bone(chain, raw) {
        chain.endBone = fileInt32Argument(raw) ?? chain.endBone;
      },
    },
    (raw, context) => {
      const next = intOr(raw, count, context);
      if (next < 0) return;
      if (next < count) for (const index of chains.keys()) if (index >= next) chains.delete(index);
      count = next;
    },
    (index) => {
      if (index < 0 || index >= count) return;
      let chain = chains.get(index);
      if (!chain) {
        chain = { index, rootBoneName: '', rootBone: -1, endBoneName: '', endBone: -1 };
        chains.set(index, chain);
      }
      return chain;
    }
  );
  // limit_angular_velocity_modifier_3d.h:52-53, limit_angular_velocity_modifier_3d.cpp:33-53
  return {
    ...parseSkeletonModifier3D(heading, properties),
    max_angular_velocity: floatArgument(
      properties.max_angular_velocity,
      TAU,
      'LimitAngularVelocityModifier3D max_angular_velocity'
    ),
    exclude: boolArgument(properties.exclude, false),
    chain_count: count,
    chains: [...chains.values()].sort((a, b) => a.index - b.index),
  };
}
