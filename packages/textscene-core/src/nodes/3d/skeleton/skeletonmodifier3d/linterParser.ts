/**
 * SkeletonModifier3D strict validators. Declare only SkeletonModifier3D's own members, the ones
 * doc/classes/SkeletonModifier3D.xml lists without `overrides=`. The NODE_BASE_TYPES base-walk
 * delivers every key from Node3D up, and re-declaring one shadows it and duplicates the rule.
 */

// The base chain. Registration happens on import, so a test that loads only this slice resolves an
// inherited key only when the ancestor is imported too.
import '../../../base/node3d/linterParser.js';
import { validatorRegistry } from '../../../../linter/ValidatorRegistry.js';
import { v } from '../../../../linter/validators/index.js';

validatorRegistry.registerAll('SkeletonModifier3D', {
  active: v.boolean('active'),
  // scene/3d/skeleton_modifier_3d.cpp:161, ADD_PROPERTY(..., "influence",
  // PROPERTY_HINT_RANGE, "0,1,0.001"); set_influence (:111) is a bare assignment.
  influence: v.float('influence', { min: 0, max: 1, hinted: 'skeleton_modifier_3d.cpp:161' }),
});
