import { familyKeyRegex } from '../../../../godot/classdb/indexedFamily.js';
import { declaredLeafResolver, firstSegment, indexedKeyRegex } from '../../../../godot/classdb/indexedKey.js';
import { SPRING_BONE_SIMULATOR_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
import { stringToInt } from '../../../../godot/string/string.js';
import { SECTION_READING } from '../../../../godot/variant/tagReader.js';
import { fileBoolArgument } from '../../../../godot/variant/variantParser.js';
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

// spring_bone_simulator_3d.h:130, :145
const INITIAL_MODES: SettingModes = { isIndividual: false, takesAllChildren: true };

const SETTING_KEY_RE = familyKeyRegex(SPRING_BONE_SIMULATOR_3D_SETTINGS, '/(.+)$');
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

function modesAtEnd(properties: Properties): ReadonlyMap<number, SettingModes> {
  const modes = new Map<number, SettingModes>();
  for (const [key, value] of Object.entries(properties)) {
    const [, indexText = '', leaf] = SETTING_KEY_RE.exec(key) ?? [];
    if (leaf === undefined) continue;
    const index = stringToInt(indexText);
    modes.set(index, modesAfter(modes.get(index) ?? INITIAL_MODES, leaf, value));
  }
  return modes;
}

function refusingBlock(leaf: string, atLine: SettingModes, atEnd: SettingModes): ModeBlock | null {
  const joint = JOINT_KEY_RE.exec(leaf);
  if (joint) return !atEnd.isIndividual && isJointConfigLeaf(joint[1]!) ? 'jointConfig' : null;
  const what = firstSegment(leaf);
  // `_set` refuses `radius/extra` before a setter reads the mode (:85).
  if (SHARED_CONFIG_SEGMENTS.has(what) && resolveSettingLeaf(leaf) !== null)
    return atLine.isIndividual ? 'sharedConfig' : null;
  if (COLLISION_SEGMENTS.has(what)) return atEnd.takesAllChildren ? 'collisions' : null;
  if (EXCLUDED_COLLISION_SEGMENTS.has(what)) return atLine.takesAllChildren ? null : 'excludedCollisions';
  return null;
}

/** Each write, by its key, that a setter of an existing setting drops for the mode of that setting. */
export function writesRefusedByMode(
  properties: Properties,
  settingCount: number
): ReadonlyMap<string, RefusedWrite> {
  const atEnd = modesAtEnd(properties);
  const atLine = new Map<number, SettingModes>();
  const refused = new Map<string, RefusedWrite>();
  for (const [key, value] of Object.entries(properties)) {
    const [, indexText = '', leaf] = SETTING_KEY_RE.exec(key) ?? [];
    if (leaf === undefined) continue;
    const index = stringToInt(indexText);
    if (index < 0 || index >= settingCount) continue;
    const modes = atLine.get(index) ?? INITIAL_MODES;
    const block = refusingBlock(leaf, modes, atEnd.get(index)!);
    if (block) refused.set(key, { block, indexText, index });
    atLine.set(index, modesAfter(modes, leaf, value));
  }
  return refused;
}
