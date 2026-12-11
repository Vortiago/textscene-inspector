import { firstSegment } from '../../../../godot/classdb/indexedKey.js';

export const JOINT_CONSTRAINTS_PREFIX = 'joint_constraints/';
const AXIS_PREFIX_RE = /^[xyz]\//;

// physical_bone_3d.cpp:452-470
export function jointConstraintKey(key: string): { axis: string; leaf: string } {
  const rest = key.slice(JOINT_CONSTRAINTS_PREFIX.length);
  const axis = AXIS_PREFIX_RE.exec(rest)?.[0] ?? '';
  return { axis, leaf: axis ? firstSegment(rest.slice(axis.length)) : rest };
}
