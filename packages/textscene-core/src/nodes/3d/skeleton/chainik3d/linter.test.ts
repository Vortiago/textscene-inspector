import { describe } from 'vitest';
import { pastCountCases } from '../../../../linter/testing/pastCountCases.js';
import { CHAIN_IK_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import '../fabrik3d/index.linter.js';

describe('ChainIK3D settings past setting_count, on FABRIK3D', () => {
  pastCountCases('FABRIK3D', CHAIN_IK_3D_SETTINGS, 'chainik3d-setting-index-out-of-range', 'root_bone');
});
