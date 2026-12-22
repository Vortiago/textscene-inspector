/**
 * CopyTransformModifier3D strict validators. doc/classes/CopyTransformModifier3D.xml lists one own
 * member, `setting_count`, and the class binds no `ADD_PROPERTY`. `_get_property_list`
 * (copy_transform_modifier_3d.cpp:83-101) builds a `settings/<i>/<leaf>` family after it calls
 * `BoneConstraint3D::get_property_list` (copy_transform_modifier_3d.cpp:84, bone_constraint_3d.h:66).
 */

// Chains through BoneConstraint3D, not past it: that tier owns the seven
// settings/ leaves this class's dispatcher delegates to, and it chains on to
// SkeletonModifier3D itself.
import '../boneconstraint3d/linterParser.js';
import { validatorRegistry, type PropertyValidator } from '../../../../linter/ValidatorRegistry.js';
import { hintedBitField, v } from '../../../../linter/validators/index.js';
import { AXIS_FLAG_NAMES, COPY_TRANSFORM_FLAG_NAMES } from '../../../../godot/scene/skeletonModifier.js';
import { settingCount } from '../shared/settingCount.js';
import { familyValidator } from '../../../../linter/validators/indexedFamily.js';
import { COPY_TRANSFORM_MODIFIER_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { boneConstraintBaseLeaves } from '../boneconstraint3d/linterParser.js';

/** Godot casts each flags leaf to `int` before the setter (copy_transform_modifier_3d.cpp:42-46). */
const FLAGS_WIDTH = 'int32';

/**
 * The five leaves CopyTransformModifier3D adds to `settings/<i>/`
 * (copy_transform_modifier_3d.cpp:90-94). Keyed by leaf name.
 */
const OWN_LEAVES: Readonly<Record<string, PropertyValidator>> = {
  // Bare assignment: copy_transform_modifier_3d.cpp:120
  copy: hintedBitField('copy', {
    hinted: 'copy_transform_modifier_3d.cpp:90',
    labels: COPY_TRANSFORM_FLAG_NAMES,
    width: FLAGS_WIDTH,
  }),
  // Bare assignment: copy_transform_modifier_3d.cpp:133
  axes: hintedBitField('axes', {
    hinted: 'copy_transform_modifier_3d.cpp:91',
    labels: AXIS_FLAG_NAMES,
    width: FLAGS_WIDTH,
  }),
  // Bare assignment: copy_transform_modifier_3d.cpp:146
  invert: hintedBitField('invert', {
    hinted: 'copy_transform_modifier_3d.cpp:92',
    labels: AXIS_FLAG_NAMES,
    width: FLAGS_WIDTH,
  }),
  // copy_transform_modifier_3d.cpp:93, BOOL, no hint, and set_relative assigns
  // (copy_transform_modifier_3d.cpp:303). The key is hidden while the setting references a node
  // (copy_transform_modifier_3d.cpp:107-109), and `is_relative()` then reads false
  // (copy_transform_modifier_3d.h:61-66), but the write lands, so a stored value is inert, not invalid.
  relative: v.boolean('relative'),
  // copy_transform_modifier_3d.cpp:94, Variant::BOOL, no hint. set_additive is a
  // bare assignment (copy_transform_modifier_3d.cpp:315).
  additive: v.boolean('additive'),
};

const settingsValidator = familyValidator(COPY_TRANSFORM_MODIFIER_3D_SETTINGS, {
  // Its own five, plus a router to each of BoneConstraint3D's seven (bone_constraint_3d.cpp:102-108),
  // which the base declares for every sibling constraint. Wildcards are prefix-granular, so this one
  // shadows the base's, and the routers repeat the walk to `findValidator('BoneConstraint3D', …)`.
  leaves: { ...OWN_LEAVES, ...boneConstraintBaseLeaves() },
  unknownCode: 'INVALID_SETTING_KEY',
  describes: 'setting',
  // No angle brackets: the sheet generator drops this straight into a Markdown
  // table cell (lintCoverage.mjs:131), where `<i>` would open italics.
  accepts: 'per-setting copy, axes and invert bit masks, plus relative and additive',
  negativeIndex: {
    cite: 'copy_transform_modifier_3d.cpp:39',
    code: 'INVALID_SETTING_INDEX',
    message: (index) =>
      `Setting index ${index} must be non-negative; CopyTransformModifier3D::_set refuses it before the write lands`,
  },
});

// `leaves` drives `boundGrounding`'s recursion, so it lists bounds, not routes: the seven base
// routers forward to seven citations, which no single tag can stand for.
settingsValidator.leaves = Object.values(OWN_LEAVES);

validatorRegistry.registerAll('CopyTransformModifier3D', {
  // copy_transform_modifier_3d.cpp:358, ADD_ARRAY_COUNT, this class's own, since
  // BoneConstraint3D binds none. Its setter is the base's `set_setting_count`.
  setting_count: settingCount('BoneConstraint3D'),

  'settings/#/*': settingsValidator,
});
