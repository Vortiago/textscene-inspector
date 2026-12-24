import { unquoteLiteral } from '../../../parser/utils';
import { firstSegment, visitIndexedKey } from '../../../godot/classdb/indexedKey.js';
import { fileInt32Argument } from '../../../godot/variant/variantParser.js';
import { propertyWrites } from '../../../parser/overridePropertyWrites.js';
import { MAX_WALKED_ELEMENTS } from '../../2d/ui/shared/countWalk';

interface TransitionPorts {
  /** The name of each input, in port order. */
  names: string[];
  /** Whether a saved index that names no input becomes the first. */
  repairsIndex: boolean; // animation_blend_tree.cpp:1304-1318
}

/** The inputs of an AnimationNodeTransition. Godot sets each key in the order of the file. */
export function transitionPorts(data: Readonly<Record<string, string>>): TransitionPorts {
  const names: string[] = [];
  let repairsIndex = false;
  for (const [key, value] of propertyWrites(data)) {
    if (key === 'input_count') {
      resizePorts(names, Math.min(fileInt32Argument(value) ?? names.length, MAX_WALKED_ELEMENTS));
      repairsIndex = true;
      continue;
    }
    const port = namedPort(key, value);
    // animation_blend_tree.cpp:1111
    if (port === null || port > names.length) continue;
    // animation_blend_tree.cpp:1230
    if (port < names.length) repairsIndex = true;
    const name = unquoteLiteral(value.trim());
    if (isInputName(name)) names[port] = name;
  }
  return { names, repairsIndex };
}

/** animation_blend_tree.cpp:1101-1102 */
function namedPort(key: string, value: string): number | null {
  let port: number | null = null;
  visitIndexedKey(key, value, 'input_', 'to_int', (_key, _indexText, index, leaf) => {
    if (firstSegment(leaf) === 'name') port = index;
  });
  return port;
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
