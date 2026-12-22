import type { LintRule, Diagnostic, RuleContext } from '../../../../linter/types.js';
import type { RawNode } from '../../../../parser/types.js';
import { ruleRegistry } from '../../../../linter/RuleRegistry.js';
import { listWrittenIndices } from '../../../../linter/reportedIndices.js';
import { descendsFromClass } from '../../../../godot/classdb/classBaseTypes.js';
import { ruleCount } from '../../../../godot/variant/intSlots.js';
import { boolSlotValue } from '../../../../godot/variant/variantBool.js';
import {
  declaredLeafResolver,
  firstSegment,
  indexedElements,
  indexedKeyRegex,
} from '../../../../godot/classdb/indexedKey.js';
import { familyKeyRegex } from '../../../../godot/classdb/indexedFamily.js';
import { SPRING_BONE_SIMULATOR_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { droppedSettingReport } from '../shared/droppedSettings.js';
import { droppedNestedWriteReport, type NestedArray } from '../../../../linter/droppedNestedWrites.js';
import { stringToInt } from '../../../../godot/string/string.js';
import { SETTING_LEAVES } from './settingLeaves.js';
import { armEmits, pastCountArm, reportArm, type RuleArms } from '../../../../linter/ruleArms.js';

const arms = {
  settingIndexOutOfRange: pastCountArm(
    SPRING_BONE_SIMULATOR_3D_SETTINGS,
    'springbonesimulator3d-setting-index-out-of-range'
  ),
  sharedConfigIgnored: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-shared-config-ignored',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:644' },
  },
  jointConfigIgnored: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-joint-config-ignored',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:914' },
  },
  collisionListIgnored: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-collision-list-ignored',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:1150' },
  },
  jointIndexOutOfRange: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-joint-index-out-of-range',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:918' },
  },
  collisionIndexOutOfRange: {
    severity: 'error',
    ruleName: 'springbonesimulator3d-collision-index-out-of-range',
    grounding: { kind: 'engine', at: 'spring_bone_simulator_3d.cpp:1154' },
  },
} as const satisfies RuleArms<string>;

/**
 * Any `settings/<i>/…` leaf, whatever its depth. Every index position here (the setting, the joint,
 * the collision) is read with a bare `path.get_slicec('/', n).to_int()` and no validity gate
 * (spring_bone_simulator_3d.cpp:42, :122, :143, :147), so {@link stringToInt} reads the whole
 * segment as the `int` Godot stores.
 */
const SETTING_KEY_RE = familyKeyRegex(SPRING_BONE_SIMULATOR_3D_SETTINGS, '/(.+)$');
/**
 * The segment below a joint index, for the individual-mode check. `prop = get_slicec('/', 4)`
 * (:123) reads that segment alone, so `joints/0/radius/extra` reaches set_joint_radius.
 */
const JOINT_KEY_RE = indexedKeyRegex('^joints/#/([^/]+)', 'to_int');

/**
 * The `settings/<i>/<leaf>` leaf a key reaches through a tail `_set` ignores:
 * `individual_config/extra` is `individual_config` (:73), and `radius/extra` reaches none (:85).
 */
const resolveSettingLeaf = declaredLeafResolver(Object.keys(SETTING_LEAVES));

/**
 * The first segment below the setting index for every leaf of the shared block, the list
 * `_validate_dynamic_prop` hides when the config is individual (:373-376). set_radius and its eight
 * siblings return when the setting is individual (:644, :658, :678, :692, :712, :726, :746, :760,
 * :781, :795, :810).
 */
const SHARED_CONFIG_SEGMENTS: ReadonlySet<string> = new Set([
  'rotation_axis',
  'rotation_axis_vector',
  'radius',
  'stiffness',
  'drag',
  'gravity',
]);

/**
 * The per-joint leaves whose setters return unless the config is individual (:914, :934, :951,
 * :968, :1003, :1029). Either way the write vanishes silently, which ADR-0032 grounds a diagnostic
 * on. `bone` and `bone_name` are absent: both are refused in either mode, and Godot writes them
 * itself in shared mode (see jointLeaves.ts).
 */
const JOINT_CONFIG_LEAVES: ReadonlySet<string> = new Set([
  'rotation_axis',
  'rotation_axis_vector',
  'radius',
  'stiffness',
  'drag',
  'gravity',
  'gravity_direction',
]);

/**
 * The `what` segments that land only while `enable_all_child_collisions` is false:
 * set_collision_path (:1150-1152) and set_collision_count (:1181-1183) return when it is true.
 * Neither branch reads an option below `what` (:146-150), so a tail reaches the setter, and a
 * missing collision index is `"".to_int()`, collision 0.
 */
const EXPLICIT_COLLISION_SEGMENTS: ReadonlySet<string> = new Set(['collisions', 'collision_count']);
/**
 * The `what` segments that land only while `enable_all_child_collisions` is true:
 * set_exclude_collision_path (:1094-1096) and set_exclude_collision_count (:1125-1127) return
 * when it is false.
 */
const EXCLUDE_COLLISION_SEGMENTS: ReadonlySet<string> = new Set([
  'exclude_collisions',
  'exclude_collision_count',
]);

type SettingLeaves = ReadonlyMap<number, ReadonlyMap<string, string>>;

const isIndividual = (settings: SettingLeaves, setting: number): boolean =>
  readBool(settings.get(setting)?.get('individual_config'), false);

/** An absent key is true, so the exclusion list is the live one (spring_bone_simulator_3d.h:145). */
const takesAllChildren = (settings: SettingLeaves, setting: number): boolean =>
  readBool(settings.get(setting)?.get('enable_all_child_collisions'), true);

/** Each array of a setting that a write reaches in the setting's own mode. */
function droppedArrayWrites(node: RawNode, settings: SettingLeaves): Diagnostic[] {
  const family = SPRING_BONE_SIMULATOR_3D_SETTINGS;
  const joints: NestedArray = {
    family,
    segment: 'joints',
    countLeaf: 'joint_count',
    refusal:
      'set_joint_radius and its siblings test ERR_FAIL_INDEX(p_joint, joints.size()) (spring_bone_simulator_3d.cpp:918)',
    reachesTest: (leaf, setting) =>
      JOINT_CONFIG_LEAVES.has(firstSegment(leaf)) && isIndividual(settings, setting),
  };
  const collisions: NestedArray = {
    family,
    segment: 'collisions',
    countLeaf: 'collision_count',
    refusal:
      'set_collision_path tests ERR_FAIL_INDEX(p_collision, setting_collisions.size()) (spring_bone_simulator_3d.cpp:1154)',
    reachesTest: (_leaf, setting) => !takesAllChildren(settings, setting),
  };
  const excludedCollisions: NestedArray = {
    family,
    segment: 'exclude_collisions',
    countLeaf: 'exclude_collision_count',
    refusal:
      'set_exclude_collision_path tests ERR_FAIL_INDEX(p_collision, setting_exclude_collisions.size()) (spring_bone_simulator_3d.cpp:1098)',
    reachesTest: (_leaf, setting) => takesAllChildren(settings, setting),
  };
  return [
    ...droppedNestedWriteReport(node, joints, arms.jointIndexOutOfRange),
    ...droppedNestedWriteReport(node, collisions, arms.collisionIndexOutOfRange),
    ...droppedNestedWriteReport(node, excludedCollisions, arms.collisionIndexOutOfRange),
  ];
}

/** A `.tscn` boolean, or the C++ default when the key is absent. */
function readBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  return boolSlotValue(raw) === true;
}

function checkSpringBoneSimulator3D(context: RuleContext): Diagnostic[] {
  const { node } = context;
  const diagnostics = droppedSettingReport(
    node,
    SPRING_BONE_SIMULATOR_3D_SETTINGS,
    arms.settingIndexOutOfRange
  );
  const rawProps = node.rawProperties;

  // Absent means zero: `LocalVector<SpringBone3DSetting *> settings`
  // (spring_bone_simulator_3d.h:157) starts empty, which is the XML's default="0".
  const countRaw = rawProps.setting_count;
  const count = ruleCount(countRaw);
  // Neither an unreadable count nor a non-finite one is a ceiling to count
  // against; each is already its own validator's diagnostic.
  if (count === null) return diagnostics;

  // Keyed by each index text as the file writes it, to the setting it resolves to.
  const sharedIgnored = new Map<string, number>();
  const jointIgnored = new Map<string, number>();
  const collisionIgnored = new Map<string, number>();
  const excludeIgnored = new Map<string, number>();

  // Grouped by the setting `_set` resolves each key to, so `settings/00/…` and `settings/0/…` are
  // one setting and every leaf finds the siblings written beside it under either spelling.
  const settings = indexedElements(
    rawProps,
    SPRING_BONE_SIMULATOR_3D_SETTINGS.prefix,
    SPRING_BONE_SIMULATOR_3D_SETTINGS.indexParse,
    resolveSettingLeaf
  );

  for (const key of Object.keys(rawProps)) {
    const indexed = SETTING_KEY_RE.exec(key);
    if (!indexed) continue;
    const indexText = indexed[1]!;
    const leaf = indexed[2]!;
    const index = stringToInt(indexText);
    // `_set` refuses an index outside the settings before the mode-gated setters (:44).
    if (index < 0 || index >= count) continue;

    const individual = isIndividual(settings, index);
    const allChildCollisions = takesAllChildren(settings, index);

    // `what = get_slicec('/', 2)` (:43), the segment every branch of `_set` tests.
    const what = firstSegment(leaf);
    const joint = JOINT_KEY_RE.exec(leaf);
    if (joint) {
      if (!individual && JOINT_CONFIG_LEAVES.has(joint[1]!)) jointIgnored.set(indexText, index);
    } else if (
      individual &&
      SHARED_CONFIG_SEGMENTS.has(what) &&
      // Only a key that reaches a setter meets its mode gate. `_set` refuses `radius/extra`
      // first (:85), and the validator reports it unknown.
      resolveSettingLeaf(leaf) !== null
    ) {
      sharedIgnored.set(indexText, index);
    }

    if (allChildCollisions && EXPLICIT_COLLISION_SEGMENTS.has(what)) {
      collisionIgnored.set(indexText, index);
    }
    if (!allChildCollisions && EXCLUDE_COLLISION_SEGMENTS.has(what)) {
      excludeIgnored.set(indexText, index);
    }
  }

  if (sharedIgnored.size > 0) {
    reportArm(
      diagnostics,
      arms.sharedConfigIgnored,
      node,
      `SpringBoneSimulator3D setting(s) ${listWrittenIndices(sharedIgnored)} carry the shared ` +
        'rotation_axis/radius/stiffness/drag/gravity block while individual_config is true. ' +
        'set_radius and its siblings return before assigning whenever the config is ' +
        'individual (spring_bone_simulator_3d.cpp:644), so the values are dropped and the ' +
        'settings/<i>/joints/<j>/… block drives the chain instead.'
    );
  }

  if (jointIgnored.size > 0) {
    reportArm(
      diagnostics,
      arms.jointConfigIgnored,
      node,
      `SpringBoneSimulator3D setting(s) ${listWrittenIndices(jointIgnored)} tune ` +
        'settings/<i>/joints/<j>/… while individual_config is false. set_joint_radius and ' +
        'its siblings return before assigning unless the config is individual ' +
        '(spring_bone_simulator_3d.cpp:914), and _update_joints then overwrites the joint ' +
        'list from the shared block, so these values never reach the simulation.'
    );
  }

  if (collisionIgnored.size > 0) {
    reportArm(
      diagnostics,
      arms.collisionListIgnored,
      node,
      `SpringBoneSimulator3D setting(s) ${listWrittenIndices(collisionIgnored)} carry an explicit ` +
        'collision list while enable_all_child_collisions is true (its default, ' +
        'spring_bone_simulator_3d.h:145). set_collision_path returns before storing the ' +
        'path in that state (spring_bone_simulator_3d.cpp:1150-1152), so the list is ' +
        'dropped; set exclude_collisions instead, or turn the flag off.'
    );
  }

  if (excludeIgnored.size > 0) {
    reportArm(
      diagnostics,
      arms.collisionListIgnored,
      node,
      `SpringBoneSimulator3D setting(s) ${listWrittenIndices(excludeIgnored)} carry an exclude ` +
        'collision list while enable_all_child_collisions is false. ' +
        'set_exclude_collision_path returns before storing the path in that state ' +
        '(spring_bone_simulator_3d.cpp:1094-1096), so the exclusions are dropped and only ' +
        'the explicit collisions list is consulted.'
    );
  }

  return [...diagnostics, ...droppedArrayWrites(node, settings)];
}

const springBoneSimulator3DValidationRule: LintRule = {
  meta: {
    name: 'valid-springbonesimulator3d-settings',
    description:
      "Validates SpringBoneSimulator3D's settings/<i>/… indices against setting_count, its joint and " +
      'collision indices against the counts of their setting, its ' +
      'two config modes against individual_config, and its two collision lists against ' +
      'enable_all_child_collisions',
    category: 'validation',
    applicableNodeTypeMatcher: (nodeType) => descendsFromClass(nodeType, 'SpringBoneSimulator3D'),
    emits: armEmits(arms),
  },
  check: checkSpringBoneSimulator3D,
};

ruleRegistry.register(springBoneSimulator3DValidationRule);
