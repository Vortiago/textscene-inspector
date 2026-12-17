import { describe } from 'vitest';
import { pastCountCases } from '../../../../linter/testing/pastCountCases.js';
import { BONE_CONSTRAINT_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import '../aimmodifier3d/index.linter.js';

describe('BoneConstraint3D settings past setting_count, on AimModifier3D', () => {
  pastCountCases(
    'AimModifier3D',
    BONE_CONSTRAINT_3D_SETTINGS,
    'boneconstraint3d-setting-index-out-of-range',
    'amount'
  );
});
