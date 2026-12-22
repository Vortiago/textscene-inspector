import type { InstructionRow } from '../language/instructionTable.generated.js';
import { instruction, overloadInstructions, signatureInstruction } from '../language/instructions.js';
import { isOpaqueType } from '../language/types.js';
import { GLSL_FUNCTION_ROWS } from './glslBuiltIns.js';
import { canonicalType, convertsImplicitly, glslShapeOf, withScalar } from './glslTypes.js';

/** Rows only GLSL has, made once each. Written only by `glslRow`. */
const GLSL_ROWS = new Map<string, InstructionRow>();

/** The row `id` of GLSL alone, made the first time it is asked for. */
function glslRow(
  id: string,
  family: string,
  source: string,
  returns: string,
  args: readonly string[]
): InstructionRow {
  const known = GLSL_ROWS.get(id);
  if (known) return known;
  const row: InstructionRow = { id, family, source, owner: '#1830', returns, args };
  GLSL_ROWS.set(id, row);
  return row;
}

/** The row of operator `op` over `args` that gives `returns`: Godot's, or one of GLSL's section 5.9. */
export function operatorRow(op: string, args: readonly string[], returns: string): InstructionRow {
  const types = args.map(canonicalType);
  return (
    signatureInstruction(op, types) ??
    glslRow(
      `${op}(${types.join(',')})`,
      'glsl operator',
      'GLSL 4.50, section 5.9',
      canonicalType(returns),
      types
    )
  );
}

/** The row of the constructor `type(args)`: Godot's, or one of GLSL's section 5.4. */
export function constructorRow(type: string, args: readonly string[]): InstructionRow {
  const name = canonicalType(type);
  const types = args.map(canonicalType);
  return (
    signatureInstruction(name, types) ??
    glslRow(`${name}(${types.join(',')})`, 'glsl constructor', 'GLSL 4.50, section 5.4', name, types)
  );
}

/** A row Godot's table holds by id: `OP_INDEX`, `OP_CALL`, `OP_STRUCT`, `OP_EMPTY`. */
export const namedRow = (id: string): InstructionRow => instruction(id)!;

/** Only `builtInOverloads` adds entries. The fixed instruction tables never change, so none expire. */
const overloads = new Map<string, readonly InstructionRow[]>();

/** GLSL's rows, then Godot's other signatures, then the 16-bit float form of each float row. */
export function builtInOverloads(name: string): readonly InstructionRow[] {
  const cached = overloads.get(name);
  if (cached) return cached;
  const glsl = GLSL_FUNCTION_ROWS.get(name) ?? [];
  const own = new Set(glsl.map((row) => row.id));
  const godot = overloadInstructions(name).filter(
    (row) => row.family.includes('function') && !own.has(row.id)
  );
  const rows = [...glsl, ...godot];
  // Only the two fixed instruction tables can add names. A miss can be any identifier the user typed.
  if (rows.length === 0) return rows;
  const expanded = [...rows, ...rows.flatMap((row) => float16Row(name, row) ?? [])];
  overloads.set(name, expanded);
  return expanded;
}

/** `GL_EXT_shader_explicit_arithmetic_types` adds a `float16_t` form. Nothing with a texture or no float. */
function float16Row(name: string, row: InstructionRow): InstructionRow | undefined {
  const types = [row.returns ?? 'void', ...(row.args ?? [])];
  if (types.some(isOpaqueType) || !types.some((type) => glslShapeOf(type)?.scalar === 'float'))
    return undefined;
  const to16 = (type: string) => {
    const shape = glslShapeOf(type);
    return shape?.scalar === 'float' ? withScalar(shape, 'float16') : type;
  };
  const args = (row.args ?? []).map(to16);
  const source = 'GL_EXT_shader_explicit_arithmetic_types';
  return glslRow(`${name}(${args.join(',')})`, 'glsl function', source, to16(row.returns ?? 'void'), args);
}

/** Section 6.1: the exact match, else the fewest implicit conversions, else nothing. */
export function resolvedOverload(
  rows: readonly InstructionRow[],
  args: readonly string[],
  written?: ReadonlySet<number>
): InstructionRow | undefined {
  let best: InstructionRow | undefined;
  let fewest = Number.POSITIVE_INFINITY;
  candidate: for (const row of rows) {
    const params = row.args ?? [];
    if (params.length !== args.length) continue;
    let conversions = 0;
    for (let index = 0; index < params.length; index++) {
      // An out argument takes the parameter's value, so the parameter converts to the argument.
      const [from, to] = written?.has(index)
        ? [params[index]!, args[index]!]
        : [args[index]!, params[index]!];
      if (from === to || canonicalType(from) === canonicalType(to)) continue;
      if (!convertsImplicitly(from, to)) continue candidate;
      conversions++;
      if (conversions >= fewest) continue candidate;
    }
    if (conversions === 0) return row;
    best = row;
    fewest = conversions;
  }
  return best;
}
