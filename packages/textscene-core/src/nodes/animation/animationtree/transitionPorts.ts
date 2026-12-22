import { unquoteLiteral } from '../../../parser/utils';
import { slotInt } from '../../../godot/variant/intSlots.js';

interface TransitionPorts {
  /** The name of each input, in port order. */
  names: string[];
  /** Whether a saved index that names no input becomes the first (animation_blend_tree.cpp:1304-1318). */
  repairsIndex: boolean;
}

const INPUT_NAME_KEY = /^input_(\d+)\/name$/;

/** The inputs of an AnimationNodeTransition. Godot sets each key in the order of the file. */
export function transitionPorts(data: Readonly<Record<string, string>>): TransitionPorts {
  const names: string[] = [];
  let repairsIndex = false;
  for (const [key, value] of Object.entries(data)) {
    const literal = unquoteLiteral(value.trim());
    if (key === 'input_count') {
      resizePorts(names, slotInt(literal) ?? 0);
      repairsIndex = true;
      continue;
    }
    const port = namedPort(key);
    // animation_blend_tree.cpp:1111 refuses a port past the next free one.
    if (port === null || port > names.length) continue;
    // animation_blend_tree.cpp:1230: a new name sets `pending_update`, where a new input does not.
    if (port < names.length) repairsIndex = true;
    if (isInputName(literal)) names[port] = literal;
  }
  return { names, repairsIndex };
}

function namedPort(key: string): number | null {
  const port = INPUT_NAME_KEY.exec(key)?.[1];
  return port === undefined ? null : Number(port);
}

/** animation_blend_tree.cpp:1202-1208 */
function resizePorts(names: string[], count: number): void {
  while (names.length < count) names.push(`state_${names.length}`);
  names.length = Math.max(0, Math.min(names.length, count));
}

/** animation_tree.cpp:332 */
function isInputName(name: string): boolean {
  return !/[./]/.test(name);
}
