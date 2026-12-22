import type { LintRule, Diagnostic } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { extractNodePath } from '../../../../linter/linterUtils.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { ruleCount } from '../../../../godot/variant/intSlots.js';
import { listIndices, unsatisfiedIndices } from '../../../../linter/reportedIndices.js';
import { indexedElements } from '../../../../godot/classdb/indexedKey.js';
import { ITERATE_IK_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedNestedWriteReport, type NestedArray } from '../../../../linter/droppedNestedWrites.js';
import { emptiedByBones } from '../shared/jointsEmptiedByBones.js';
import { resolveIterateJointLeaf, resolveIterateSettingLeaf } from './linterParser.js';
import { armDiagnostic, armEmits, groundedArm, type RuleArms } from '../../../../linter/ruleArms.js';

const arms = {
  settingMissingTargetNode: groundedArm('iterateik3d-setting-missing-target-node', {
    kind: 'configuration-warning',
  }),
  jointIndexOutOfRange: {
    severity: 'error',
    ruleName: 'iterateik3d-joint-index-out-of-range',
    grounding: { kind: 'engine', at: 'iterate_ik_3d.cpp:219' },
  },
  jointsEmptied: {
    severity: 'error',
    ruleName: 'iterateik3d-joints-emptied',
    grounding: { kind: 'engine', at: 'chain_ik_3d.cpp:422' },
  },
} as const satisfies RuleArms<string>;

const JOINTS: NestedArray = {
  family: ITERATE_IK_3D_SETTINGS,
  segment: 'joints',
  countLeaf: 'joint_count',
  refusal: 'Each joint setter tests ERR_FAIL_INDEX(p_joint, joint_settings.size()) (iterate_ik_3d.cpp:219)',
  reachesTest: (leaf) => resolveIterateJointLeaf(leaf) !== null,
  emptying: emptiedByBones('chain_ik_3d.cpp:421-422', arms.jointsEmptied),
};

// `IterateIK3D::get_configuration_warnings` iterate_ik_3d.cpp:158-167
/** No descendant overrides this warning, so it covers each of them. */
function missingTargetReport(node: RawNode): Diagnostic[] {
  const rawProps = node.rawProperties;

  // Absent means zero: the setting array starts empty (ik_modifier_3d.h:69),
  // which is the XML's default="0" for setting_count.
  const countRaw = rawProps.setting_count;
  const count = ruleCount(countRaw);
  // A malformed setting_count is the validator's own diagnostic, and a
  // non-finite one is altered at parse.
  if (count === null) return [];

  // Grouped by the setting `_set` resolves each key to: it reads the index with a bare
  // `path.get_slicec('/', 1).to_int()` and no validity gate (iterate_ik_3d.cpp:37), so
  // `settings/x0/target_node` sets setting 0's target.
  const settings = indexedElements(
    rawProps,
    ITERATE_IK_3D_SETTINGS.prefix,
    ITERATE_IK_3D_SETTINGS.indexParse,
    resolveIterateSettingLeaf
  );

  // The walk is bounded as well as the message: `setting_count` is an INT slot
  // with no ceiling, so `0..count` can be two billion iterations. See
  // `reportedIndices.ts`.
  const targeted = new Set<number>();
  for (const [index, leaves] of settings) {
    if (index >= count) continue;
    const raw = leaves.get('target_node');
    if (raw !== undefined && extractNodePath(raw) !== null) targeted.add(index);
  }
  const { listed: missing, total } = unsatisfiedIndices(count, targeted);
  if (total === 0) return [];

  return [
    armDiagnostic(
      arms.settingMissingTargetNode,
      node,
      `${node.type} '${node.name}' setting(s) ${listIndices(missing, total)} have no target_node. ` +
        "IterateIK3D resolves 'settings/<i>/target_node' during IK solving and skips a setting " +
        'with none (iterate_ik_3d.cpp:511), so this chain of bones is never posed.'
    ),
  ];
}

const iterateIK3DSettingsRule: LintRule = {
  meta: {
    name: 'valid-iterateik3d-settings',
    description:
      'Reports an IterateIK3D-family setting with no target_node, which Godot skips, and a joint write outside the joint_count of its setting, which Godot drops',
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'IterateIK3D'),
    emits: armEmits(arms),
  },
  check: ({ node }) => [
    ...missingTargetReport(node),
    ...droppedNestedWriteReport(node, JOINTS, arms.jointIndexOutOfRange),
  ],
};

ruleRegistry.register(iterateIK3DSettingsRule);
