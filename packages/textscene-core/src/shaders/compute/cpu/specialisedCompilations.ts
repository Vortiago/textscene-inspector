import { withCompileWork } from '../../language/compileWork.js';
import { perObject } from '@textscene/utils/perObject';
import { specializationValuesOf, type ComputeProgram } from '../computeProgram.js';
import type { SpecializationValue } from '../dispatchTypes.js';
import { CompiledProgram } from './compiledProgram.js';

/** A caller that sweeps a constant would keep a compilation per value: past this many, the oldest goes. */
const SPECIALISATIONS_KEPT = 8;

/** Each program's compilations by their values, oldest first: a hit moves its entry to the end. */
const compilationsOf = perObject((_program: ComputeProgram) => new Map<string, CompiledProgram>());

/** A value's key: `String`, not JSON, which writes -0 as 0 and each non-finite number as null. */
const valueKey = (value: number | boolean) => (Object.is(value, -0) ? '-0' : String(value));

/** The compiled program for `specialization`, compiled once while it stays among the recent sets. */
export function compiledFor(
  program: ComputeProgram,
  specialization: readonly SpecializationValue[] = [],
  isTraced: boolean
): CompiledProgram {
  const byValues = compilationsOf(program);
  const key = `${isTraced}:${specialization.map(({ id, value }) => `${id}=${valueKey(value)}`).join(',')}`;
  const cached = byValues.get(key);
  byValues.delete(key);
  const compiled =
    cached ??
    withCompileWork(() => new CompiledProgram(program, specializationValuesOf(specialization), isTraced));
  byValues.set(key, compiled);
  if (byValues.size > SPECIALISATIONS_KEPT) byValues.delete(byValues.keys().next().value!);
  return compiled;
}
