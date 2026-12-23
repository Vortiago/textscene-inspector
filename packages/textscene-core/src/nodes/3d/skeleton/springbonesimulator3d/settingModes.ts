import { declaredLeafResolver, firstSegment, indexedKeyRegex } from '../../../../godot/classdb/indexedKey.js';
import { SPRING_BONE_SIMULATOR_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { SPRING_BONE_SETTING_FLAGS } from '../../../../godot/scene/skeletonModifier.js';
import { SECTION_READING } from '../../../../godot/variant/tagReader.js';
import { fileBoolArgument } from '../../../../godot/variant/variantParser.js';
import { elementWrites, type ElementWrite, type ElementWrites } from '../../../../linter/elementWrites.js';
import { SETTING_LEAVES } from './settingLeaves.js';

interface SettingModes {
  readonly isIndividual: boolean;
  readonly takesAllChildren: boolean;
}

/** A part of a setting whose setters return in one of its modes. */
export type ModeBlock = 'sharedConfig' | 'jointConfig' | 'collisions' | 'excludedCollisions';

export interface RefusedWrite {
  readonly block: ModeBlock;
  readonly indexText: string;
  readonly index: number;
}

type Properties = Readonly<Record<string, string>>;

const INITIAL_MODES: SettingModes = {
  isIndividual: SPRING_BONE_SETTING_FLAGS.individualConfig,
  takesAllChildren: SPRING_BONE_SETTING_FLAGS.enableAllChildCollisions,
};

// `prop = get_slicec('/', 4)` (:123), so `joints/0/radius/extra` reaches set_joint_radius.
const JOINT_KEY_RE = indexedKeyRegex('^joints/#/([^/]+)', 'to_int');
const resolveSettingLeaf = declaredLeafResolver(Object.keys(SETTING_LEAVES));

// spring_bone_simulator_3d.cpp:644, :658, :678, :692, :712, :726, :746, :760, :781, :795, :810
const SHARED_CONFIG_SEGMENTS: ReadonlySet<string> = new Set([
  'rotation_axis',
  'rotation_axis_vector',
  'radius',
  'stiffness',
  'drag',
  'gravity',
]);

// spring_bone_simulator_3d.cpp:914, :934, :951, :968, :986, :1003, :1029
const JOINT_CONFIG_LEAVES: ReadonlySet<string> = new Set([
  'rotation_axis',
  'rotation_axis_vector',
  'radius',
  'stiffness',
  'drag',
  'gravity',
  'gravity_direction',
]);

// spring_bone_simulator_3d.cpp:1150, :1181
const COLLISION_SEGMENTS: ReadonlySet<string> = new Set(['collisions', 'collision_count']);
// spring_bone_simulator_3d.cpp:1094, :1125
const EXCLUDED_COLLISION_SEGMENTS: ReadonlySet<string> = new Set([
  'exclude_collisions',
  'exclude_collision_count',
]);

/** Whether the setter behind a joint's leaf reads the config mode before it assigns. */
export const isJointConfigLeaf = (leaf: string): boolean => JOINT_CONFIG_LEAVES.has(firstSegment(leaf));

function modesAfter(modes: SettingModes, leaf: string, value: string): SettingModes {
  const what = firstSegment(leaf);
  if (what === 'individual_config')
    return { ...modes, isIndividual: fileBoolArgument(value, SECTION_READING, modes.isIndividual) };
  if (what === 'enable_all_child_collisions')
    return { ...modes, takesAllChildren: fileBoolArgument(value, SECTION_READING, modes.takesAllChildren) };
  return modes;
}

function refusingBlock(leaf: string, modes: SettingModes): ModeBlock | null {
  const joint = JOINT_KEY_RE.exec(leaf);
  if (joint) return !modes.isIndividual && isJointConfigLeaf(joint[1]!) ? 'jointConfig' : null;
  const what = firstSegment(leaf);
  // `_set` refuses `radius/extra` before a setter reads the mode (:85).
  if (SHARED_CONFIG_SEGMENTS.has(what) && resolveSettingLeaf(leaf) !== null)
    return modes.isIndividual ? 'sharedConfig' : null;
  if (COLLISION_SEGMENTS.has(what)) return modes.takesAllChildren ? 'collisions' : null;
  if (EXCLUDED_COLLISION_SEGMENTS.has(what)) return modes.takesAllChildren ? null : 'excludedCollisions';
  return null;
}

interface SettingsInModes {
  /** The writes of each setting, where one that the mode drops at its own line does not land. */
  readonly settings: ElementWrites;
  /** The last write of each key, where a setter drops it for the mode. */
  readonly refused: ReadonlyMap<string, RefusedWrite>;
}

export function settingsInModes(properties: Properties): SettingsInModes {
  const settings = new Map<number, ElementWrite[]>();
  const refused = new Map<string, RefusedWrite>();
  for (const [index, writes] of elementWrites(properties, SPRING_BONE_SIMULATOR_3D_SETTINGS)) {
    let modes = INITIAL_MODES;
    const inModes = writes.map((write) => {
      if (!write.lands) return write;
      const { key, value, elementText, path } = write;
      const block = refusingBlock(path, modes);
      modes = modesAfter(modes, path, value);
      if (!block) {
        refused.delete(key);
        return write;
      }
      refused.set(key, { block, indexText: elementText, index });
      return { ...write, lands: false };
    });
    settings.set(index, inModes);
  }
  return { settings, refused };
}
