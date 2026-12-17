import { describe } from 'vitest';
import { pastCountCases } from '../../../../linter/testing/pastCountCases.js';
import { LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import './index.linter.js';

describe('LimitAngularVelocityModifier3D chains past chain_count', () => {
  pastCountCases(
    'LimitAngularVelocityModifier3D',
    LIMIT_ANGULAR_VELOCITY_MODIFIER_3D_CHAINS,
    'limitangularvelocitymodifier3d-chain-index-out-of-range',
    'root_bone'
  );
});
