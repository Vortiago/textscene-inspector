import type { LintRule, Diagnostic, RuleContext } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { listWrittenIndices } from '../../../../linter/reportedIndices.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { ruleCount } from '../../../../godot/variant/intSlots.js';
import { familyKeyRegex } from '../../../../godot/classdb/indexedFamily.js';
import { BONE_TWIST_DISPERSER_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';
import { stringToInt } from '../../../../godot/string/string.js';
import { armDiagnostic, armEmits, pastCountArm, type RuleArms } from '../../../../linter/ruleArms.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(
    BONE_TWIST_DISPERSER_3D_SETTINGS,
    'bonetwistdisperser3d-setting-index-out-of-range'
  ),
  jointIndexOutOfRange: {
    severity: 'error',
    ruleName: 'bonetwistdisperser3d-joint-index-out-of-range',
    grounding: { kind: 'engine', at: 'bone_twist_disperser_3d.cpp:502' },
  },
} as const satisfies RuleArms<string>;

/**
 * The one nested leaf a scene can write, with both index texts captured. `prop =
 * path.get_slicec('/', 4)` (:67) reads that segment alone, so a tail below it reaches the setter.
 */
const JOINT_AMOUNT_KEY_RE = familyKeyRegex(
  BONE_TWIST_DISPERSER_3D_SETTINGS,
  '/joints/(#)/twist_amount(?:/|$)'
);
/**
 * The per-setting joint array size, which every joint index is measured against. `what` is one
 * segment (:38, :63), so `joint_count/extra` sizes the array too.
 */
const JOINT_COUNT_KEY_RE = familyKeyRegex(BONE_TWIST_DISPERSER_3D_SETTINGS, '/joint_count(?:/|$)');

/**
 * Which setting each `joint_count` key sizes, keyed by the resolved index, not the text: `_set` uses
 * `to_int` (bone_twist_disperser_3d.cpp:37), so `settings/00/joint_count` sizes setting 0. A later
 * key wins, as `Object.keys` keeps insertion order and Godot applies properties in file order.
 */
function resolveJointCounts(properties: Record<string, string>): Map<number, number> {
  const counts = new Map<number, number>();
  for (const key of Object.keys(properties)) {
    const match = JOINT_COUNT_KEY_RE.exec(key);
    if (!match) continue;
    const settingIndex = stringToInt(match[1]!);
    // A negative index is refused before the count is read at all.
    if (settingIndex < 0) continue;
    // A malformed count is its own validator's error. Ignoring it here leaves
    // the setting at its zero default rather than inventing a ceiling. A
    // negative one is refused outright (`ERR_FAIL_COND(p_count < 0)`, :487), so
    // `ruleCount` reads the size the vector keeps rather than the authored text.
    const count = ruleCount(properties[key]);
    if (count === null) continue;
    counts.set(settingIndex, count);
  }
  return counts;
}

/** The joint amounts Godot drops: each `<setting>/<joint>` as written, with the pair it resolves to. */
interface DroppedAmounts {
  readonly past: Map<string, [number, number]>;
  readonly early: Map<string, [number, number]>;
}

/** The setting's own diagnostic names one that `_set` cannot reach (bone_twist_disperser_3d.cpp:39). */
function droppedJointAmounts(properties: Record<string, string>, settingCount: number): DroppedAmounts {
  const jointCounts = resolveJointCounts(properties);
  const dropped: DroppedAmounts = { past: new Map(), early: new Map() };
  const sizedSettings = new Set<number>();
  let hasSettings = false;

  for (const key of Object.keys(properties)) {
    if (key === BONE_TWIST_DISPERSER_3D_SETTINGS.countKey.key) hasSettings = true;
    const sizing = JOINT_COUNT_KEY_RE.exec(key);
    if (sizing) sizedSettings.add(stringToInt(sizing[1]!));

    const amount = JOINT_AMOUNT_KEY_RE.exec(key);
    if (!amount || !hasSettings) continue;
    const pair: [number, number] = [stringToInt(amount[1]!), stringToInt(amount[2]!)];
    const [setting, joint] = pair;
    if (setting < 0 || setting >= settingCount || joint < 0) continue;

    // `joints` starts empty (bone_twist_disperser_3d.h:69), and only `set_joint_count` resizes it (:485-491).
    const isPast = joint >= (jointCounts.get(setting) ?? 0);
    if (!isPast && sizedSettings.has(setting)) continue;
    dropped[isPast ? 'past' : 'early'].set(`${amount[1]}/${amount[2]}`, pair);
  }
  return dropped;
}

const JOINT_REFUSAL =
  'set_joint_twist_amount guards with ERR_FAIL_INDEX(p_joint, joints.size()) (bone_twist_disperser_3d.cpp:502) ' +
  'and the vector is sized only by joint_count (:485-491), so the amount is dropped on load.';

function checkJointAmounts(node: RawNode): Diagnostic[] {
  const settingCount = ruleCount(node.rawProperties.setting_count);
  if (settingCount === null) return [];
  const report = (amounts: ReadonlyMap<string, [number, number]>, fault: string): Diagnostic[] => {
    if (amounts.size === 0) return [];
    const joints = `BoneTwistDisperser3D joint(s) ${listWrittenIndices(amounts)} (setting/joint)`;
    const message = `${joints} set twist_amount ${fault}. ${JOINT_REFUSAL}`;
    return [armDiagnostic(arms.jointIndexOutOfRange, node, message)];
  };
  const { past, early } = droppedJointAmounts(node.rawProperties, settingCount);
  return [
    ...report(past, 'past their own joint_count'),
    ...report(early, 'above the joint_count that sizes their array'),
  ];
}

function checkBoneTwistDisperser3D({ node }: RuleContext): Diagnostic[] {
  return [
    ...droppedSettingReport(node, BONE_TWIST_DISPERSER_3D_SETTINGS, arms.settingIndexOutOfRange),
    ...checkJointAmounts(node),
  ];
}

// No rule for `damping_curve` beside `joints/<j>/twist_amount`: `_update_curve` (:389-399) overwrites
// each amount from the curve, but `_validate_dynamic_prop` only adds `PROPERTY_USAGE_READ_ONLY`
// (:208-210) and keeps STORAGE, so Godot writes the pair on every save that uses a curve.
const boneTwistDisperser3DValidationRule: LintRule = {
  meta: {
    name: 'valid-bonetwistdisperser3d-settings',
    description:
      "Validates BoneTwistDisperser3D's settings/<i>/… indices against setting_count and its joint twist amounts against each setting's joint_count",
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'BoneTwistDisperser3D'),
    emits: armEmits(arms),
  },
  check: checkBoneTwistDisperser3D,
};

ruleRegistry.register(boneTwistDisperser3DValidationRule);
