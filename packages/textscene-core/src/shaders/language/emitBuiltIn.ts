import * as TSL from 'three/tsl';
import type { Node } from 'three/webgpu';
import { compositeOf } from './builtInComposites.js';
import { glslReturnOf } from './glslTypes.js';
import type { InstructionRow } from './instructionTable.generated.js';
import { isTextureFunction, textureCall } from './textureCalls.js';

/** three's name of each GLSL function it spells otherwise. */
const TSL_NAMES: Readonly<Record<string, string>> = {
  inversesqrt: 'inverseSqrt',
  faceforward: 'faceForward',
};

const tslMember = (name: string) => (TSL as Record<string, unknown>)[TSL_NAMES[name] ?? name];

/** Whether three/tsl has a function for the GLSL function `name`. */
const isTslFunction = (name: string): boolean => typeof tslMember(name) === 'function';

/** three/tsl's function `name`, which takes any node of a GLSL type. */
function tslFunction(name: string): (...operands: Node[]) => Node {
  if (!isTslFunction(name)) throw new Error(`expected a three/tsl function ${name}, found none`);
  return tslMember(name) as (...operands: Node[]) => Node;
}

/** Whether `builtInCall` has a node for `name`: a texture call, a composite or a three/tsl function. */
export const canEmitBuiltIn = (name: string, row: InstructionRow): boolean =>
  isTextureFunction(name) ||
  isTslFunction(name) ||
  (row.args !== undefined && compositeOf(name, row.args) !== undefined);

/** The node of the call of `row`, the built-in `name`, over `operands`, a node for each argument. */
export function builtInCall(name: string, row: InstructionRow, operands: readonly Node[]): Node {
  if (row.returns === undefined || row.args === undefined)
    throw new Error(`expected a built-in function row with types, got ${row.id}`);
  const node = isTextureFunction(name)
    ? textureCall(name, row, operands)
    : functionCall(name, row.args, operands);
  if (row.returns === 'void') return node; // Its last write, which the statement drops.
  return TSL.convert(node as never, glslReturnOf(row)!) as unknown as Node;
}

function functionCall(name: string, args: readonly string[], operands: readonly Node[]): Node {
  const composite = compositeOf(name, args);
  return composite ? composite(operands, args) : tslFunction(name)(...operands);
}
