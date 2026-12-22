import type { Argument, CallNode } from './shaderTree.js';

/**
 * Input and output qualifiers of a resolved overload, including the parameters read as values.
 * @canonical The qualifiers a user function call keeps for lowering
 */
export function callQualifiers(
  parameters: readonly Pick<Argument, 'qualifier' | 'isConst'>[]
): Pick<CallNode, 'qualifiers' | 'constInputs'> {
  const qualifiers = parameters.map((parameter) => parameter.qualifier);
  return parameters.some((parameter) => parameter.isConst)
    ? { qualifiers, constInputs: parameters.map((parameter) => !!parameter.isConst) }
    : { qualifiers };
}

/** The arguments each built-in writes, by index (`builtin_func_out_args`). */
export const OUT_ARGUMENTS: Readonly<Record<string, readonly number[]>> = {
  modf: [1],
  umulExtended: [2, 3],
  imulExtended: [2, 3],
  uaddCarry: [2],
  usubBorrow: [2],
  ldexp: [1],
  frexp: [1],
};

// Godot checks these as places, but GLSL only reads them (shader_language.cpp:3543).
export const READ_PLACES: Readonly<Record<string, readonly number[]>> = { ldexp: [1] };

const NO_ARGUMENTS: ReadonlySet<number> = new Set();

const WRITTEN_ARGUMENTS: ReadonlyMap<string, ReadonlySet<number>> = new Map(
  Object.entries(OUT_ARGUMENTS).map(([name, places]) => [
    name,
    new Set(places.filter((index) => !READ_PLACES[name]?.includes(index))),
  ])
);

/**
 * The arguments a built-in writes, in order: the places Godot checks, less the ones GLSL only reads.
 * @canonical The arguments a GLSL built-in writes
 */
export const writtenArguments = (name: string): ReadonlySet<number> =>
  WRITTEN_ARGUMENTS.get(name) ?? NO_ARGUMENTS;
