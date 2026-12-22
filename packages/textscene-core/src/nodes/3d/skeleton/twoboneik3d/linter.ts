import type { LintRule, Diagnostic, RuleContext } from '../../../../linter/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { extractNodePath } from '../../../../linter/linterUtils.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { ruleCount, ruleInt } from '../../../../godot/variant/intSlots.js';
import { listIndices, listWrittenIndices, unsatisfiedIndices } from '../../../../linter/reportedIndices.js';
import { indexedElements } from '../../../../godot/classdb/indexedKey.js';
import { familyKeyRegex } from '../../../../godot/classdb/indexedFamily.js';
import { TWO_BONE_IK_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';
import { stringToInt } from '../../../../godot/string/string.js';
import { resolveTwoBoneSettingLeaf } from './linterParser.js';
import { SecondaryDirection } from '../../../../godot/scene/skeletonModifier.js';
import {
  armEmits,
  pastCountArm,
  groundedArm,
  reportArm,
  type RuleArms,
} from '../../../../linter/ruleArms.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(TWO_BONE_IK_3D_SETTINGS, 'twoboneik3d-setting-index-out-of-range'),
  poleDirectionVectorIgnored: {
    severity: 'error',
    ruleName: 'twoboneik3d-pole-direction-vector-ignored',
    grounding: { kind: 'engine', at: 'two_bone_ik_3d.cpp:446' },
  },
  settingMissingTargetNode: groundedArm('twoboneik3d-setting-missing-target-node', {
    kind: 'configuration-warning',
  }),
} as const satisfies RuleArms<string>;

/**
 * Any `settings/<i>/…` key, its index and the path below it captured. `_set` reads the index with a
 * bare `path.get_slicec('/', 1).to_int()` into an `int` and no validity gate (two_bone_ik_3d.cpp:37),
 * so {@link stringToInt} reads the whole segment. This regex and `indexedElements` share the
 * grammar, so a key it admits is always one its siblings can look up.
 */
const SETTING_KEY_RE = familyKeyRegex(TWO_BONE_IK_3D_SETTINGS, '/(.*)$');

function checkTwoBoneIK3D(context: RuleContext): Diagnostic[] {
  const { node } = context;
  const diagnostics = droppedSettingReport(node, TWO_BONE_IK_3D_SETTINGS, arms.settingIndexOutOfRange);
  const rawProps = node.rawProperties;

  // Absent means zero: `LocalVector<IKModifier3DSetting *> settings`
  // (ik_modifier_3d.h:69) starts empty, which is the XML's default="0".
  const countRaw = rawProps.setting_count;
  const count = ruleCount(countRaw);
  // Neither an unreadable count nor a non-finite one is a ceiling to count
  // against; each is already its own validator's diagnostic.
  if (count === null) return diagnostics;

  // Keyed by each index text as the file writes it, to the setting it resolves to.
  const ignoredVectors = new Map<string, number>();

  // Grouped by the setting `_set` resolves each key to, not by its text: the bare `to_int`
  // (two_bone_ik_3d.cpp:37) has no `is_valid_int` gate, so `settings/00/…` and `settings/0/…`
  // address the same setting.
  const settings = indexedElements(
    rawProps,
    TWO_BONE_IK_3D_SETTINGS.prefix,
    TWO_BONE_IK_3D_SETTINGS.indexParse,
    resolveTwoBoneSettingLeaf
  );

  // Absence is the trigger too, since `target_node` is empty by default (two_bone_ik_3d.h), so
  // every setting in range counts. Derived, not walked: `setting_count` is an INT slot with no
  // ceiling, so `0..count` can be two billion iterations. See `reportedIndices.ts`.
  const targeted = new Set<number>();
  for (const [at, leaves] of settings) {
    const raw = leaves.get('target_node');
    // `unsatisfiedIndices` expects `satisfied` restricted to `0..count`. `indexedElements` holds
    // no negative index, which would inflate `satisfied.size` and cancel a missing target.
    if (raw !== undefined && at < count && extractNodePath(raw) !== null) targeted.add(at);
  }
  // `get_configuration_warnings()` (two_bone_ik_3d.cpp:194-206) runs two loops, and both test
  // `target_node.is_empty()`: the second, meant for the pole, never reads `pole_node`. One
  // condition, so one diagnostic here, not two.
  const missingTargets = unsatisfiedIndices(count, targeted);

  for (const key of Object.keys(rawProps)) {
    const indexed = SETTING_KEY_RE.exec(key);
    if (!indexed) continue;
    const indexText = indexed[1]!;
    const index = stringToInt(indexText);
    // `_set` refuses an index outside the settings before any setter (two_bone_ik_3d.cpp:39).
    if (index < 0 || index >= count) continue;

    // The one leaf whose write depends on a sibling: `set_pole_direction_vector`
    // (two_bone_ik_3d.cpp:444-448) returns unless `pole_direction` is `SECONDARY_DIRECTION_CUSTOM`,
    // dropping the write silently (ADR-0032). `_validate_dynamic_prop` (two_bone_ik_3d.cpp:186-188)
    // hides the key in that state, and the getter returns the axis the enum names.
    if (resolveTwoBoneSettingLeaf(indexed[2]!) !== 'pole_direction_vector') continue;
    const directionRaw = settings.get(index)?.get('pole_direction');
    // An absent `pole_direction` is the default NONE (two_bone_ik_3d.h:53).
    const direction = ruleInt(directionRaw, SecondaryDirection.NONE);
    if (direction === null) continue;
    if (direction !== SecondaryDirection.CUSTOM) ignoredVectors.set(indexText, index);
  }

  if (missingTargets.total > 0) {
    const indices = listIndices(missingTargets.listed, missingTargets.total);
    reportArm(
      diagnostics,
      arms.settingMissingTargetNode,
      node,
      `TwoBoneIK3D setting(s) ${indices} have no target_node. TwoBoneIK3D must have a target ` +
        'to work (two_bone_ik_3d.cpp:196).'
    );
  }

  if (ignoredVectors.size > 0) {
    const indices = listWrittenIndices(ignoredVectors);
    reportArm(
      diagnostics,
      arms.poleDirectionVectorIgnored,
      node,
      `TwoBoneIK3D setting(s) ${indices} set pole_direction_vector while pole_direction is ` +
        'not Custom (7). set_pole_direction_vector returns before assigning unless the ' +
        'direction is SECONDARY_DIRECTION_CUSTOM (two_bone_ik_3d.cpp:446), so the vector is ' +
        'dropped and get_pole_direction_vector keeps returning the axis the enum names.'
    );
  }

  return diagnostics;
}

const twoBoneIK3DValidationRule: LintRule = {
  meta: {
    name: 'valid-twoboneik3d-settings',
    description:
      "Validates TwoBoneIK3D's settings/<i>/… indices against setting_count and its pole direction vector against pole_direction",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'TwoBoneIK3D'),
    emits: armEmits(arms),
  },
  check: checkTwoBoneIK3D,
};

ruleRegistry.register(twoBoneIK3DValidationRule);
