import { withCompileWork } from '../../language/compileWork.js';
import { perObject } from '@textscene/utils/perObject';
import { specializationValuesOf, type ComputeProgram } from '../computeProgram.js';
import type { SpecializationValue } from '../dispatchTypes.js';
import { CompiledProgram } from './compiledProgram.js';
import { KEPT_LOCAL_LANES_AT_MOST } from './valueBudget.js';

/** A caller that sweeps a constant would keep a compilation per value: past this many, the oldest goes. */
const SPECIALISATIONS_KEPT = 8;

/** The compilations of every program kept together: a dropped program's leave only through this bound. */
const COMPILATIONS_KEPT = 32;

/** The zero-value lanes the compilations of every program keep together: two of the largest, 64 MiB. */
const KEPT_LANES_AT_MOST = 2 * KEPT_LOCAL_LANES_AT_MOST;

/** Each program's compilations by their values, oldest first: a hit moves its entry to the end. */
const compilationsOf = perObject((_program: ComputeProgram) => new Map<string, CompiledProgram>());

/** Written only by `keep` and `forget`: every kept compilation, oldest first, with its entry's place. */
// eslint-disable-next-line no-restricted-syntax -- forgetPastBounds bounds its size and lanes
const kept = new Map<
  CompiledProgram,
  { readonly byValues: Map<string, CompiledProgram>; readonly key: string }
>();

/** The `keptLanes` of every compilation in `kept`. */
let keptLanes = 0;

/** A value's key: `String`, not JSON, which writes -0 as 0 and each non-finite number as null. */
const valueKey = (value: number | boolean) => (Object.is(value, -0) ? '-0' : String(value));

function forget(compiled: CompiledProgram): void {
  const place = kept.get(compiled)!;
  place.byValues.delete(place.key);
  kept.delete(compiled);
  keptLanes -= compiled.keptLanes;
}

function keep(compiled: CompiledProgram, byValues: Map<string, CompiledProgram>, key: string): void {
  if (kept.delete(compiled)) keptLanes -= compiled.keptLanes;
  byValues.delete(key);
  byValues.set(key, compiled);
  kept.set(compiled, { byValues, key });
  keptLanes += compiled.keptLanes;
}

/** Drops the oldest compilations past either bound, never `newest`, which the dispatch runs. */
function forgetPastBounds(newest: CompiledProgram, byValues: Map<string, CompiledProgram>): void {
  if (byValues.size > SPECIALISATIONS_KEPT) forget(byValues.values().next().value!);
  for (const oldest of kept.keys()) {
    const isWithinBounds = keptLanes <= KEPT_LANES_AT_MOST && kept.size <= COMPILATIONS_KEPT;
    if (isWithinBounds || oldest === newest) return;
    forget(oldest);
  }
}

/** The compiled program for `specialization`, compiled once while it stays among the recent sets. */
export function compiledFor(
  program: ComputeProgram,
  specialization: readonly SpecializationValue[] = [],
  isTraced: boolean
): CompiledProgram {
  const byValues = compilationsOf(program);
  const key = `${isTraced}:${specialization.map(({ id, value }) => `${id}=${valueKey(value)}`).join(',')}`;
  const compiled =
    byValues.get(key) ??
    withCompileWork(() => new CompiledProgram(program, specializationValuesOf(specialization), isTraced));
  keep(compiled, byValues, key);
  forgetPastBounds(compiled, byValues);
  return compiled;
}
