import { compileCompute, type ComputeDiagnostic } from './compileCompute.js';
import type { ComputeSource } from './computeFile.js';
import type { ComputeProgram } from './computeProgram.js';
import type { ComputeRunner } from './computeRunner.js';
import { bindingsBySlot, heldBytesOf, keyOf } from './bindingSlots.js';
import { ComputeDispatchError } from './checkDispatch.js';
import { traceBytesOf } from './cpu/frame.js';
import type { ComputeResult } from './dispatchCompute.js';
import type { ComputeBinding, ComputeDispatch } from './dispatchTypes.js';

/** One state of a live compute file: its source, and the dispatches to run in order on it. */
export interface ComputeRevision {
  readonly source: ComputeSource;
  /** Each binds only what it replaces; the rest keep what the session holds. */
  readonly dispatches: readonly ComputeDispatch[];
}

/** A revision's answer: what each dispatch did and the resources after the last, or the source's refusal. */
export type ComputeOutcome =
  | {
      readonly revision: number;
      readonly program: ComputeProgram;
      readonly results: readonly ComputeResult[];
      /** Owned by the caller: plain bytes, with no GPU handle behind them. */
      readonly resources: readonly ComputeBinding[];
      readonly refusal?: undefined;
    }
  | { readonly revision: number; readonly refusal: ComputeDiagnostic; readonly program?: undefined };

/** The source a program was compiled from, with each include it read, to tell an edit from a rerun. */
interface CompiledSource {
  readonly source: ComputeSource;
  readonly includes: ReadonlyMap<string, string | undefined>;
  readonly program: ComputeProgram;
}

/** A revision keeps each dispatch's result, so its dispatches together may return at most this. */
const REVISION_RESULT_BYTES_AT_MOST = 2 ** 28;

/** A revision runs its dispatches in turn and keeps a result per dispatch, so it runs at most this many. */
const DISPATCHES_PER_REVISION_AT_MOST = 2 ** 12;

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError';

/** A compute file under edit: a revision stops the one before, and the resources at its slots persist. */
export class ComputeSession {
  private revision = 0;
  private running: AbortController | undefined;
  private compiled: CompiledSource | undefined;
  /** Written only by a revision that finishes while it is the newest. */
  private resources = new Map<string, ComputeBinding>();
  private newest: ComputeOutcome | undefined;

  constructor(private readonly runner: ComputeRunner) {}

  /** The newest revision that ran; a refused revision leaves it as it was. */
  get latest(): ComputeOutcome | undefined {
    return this.newest;
  }

  /** Runs `revision` and answers its outcome, or nothing once a newer revision or `release` supersedes it. */
  async run(revision: ComputeRevision): Promise<ComputeOutcome | undefined> {
    if (revision.dispatches.length > DISPATCHES_PER_REVISION_AT_MOST)
      throw new ComputeDispatchError([
        `expected at most ${DISPATCHES_PER_REVISION_AT_MOST} dispatches in a revision, found ${revision.dispatches.length}`,
      ]);
    this.running?.abort();
    const running = new AbortController();
    this.running = running;
    const number = ++this.revision;
    const compilation = this.compile(revision.source);
    if (compilation.refusal) return this.settle(number, { revision: number, refusal: compilation.refusal });
    const program = compilation.program;
    const resources = new Map(this.resources);
    const results: ComputeResult[] = [];
    let resultBytes = 0;
    try {
      for (const dispatch of revision.dispatches) {
        // eslint-disable-next-line work/nested-loop-spends-work -- a run, not a compile: `checkDispatch` bounds the slots.
        for (const binding of bindingsBySlot(program.slots, dispatch))
          if (binding) resources.set(keyOf(binding), binding);
        const bound = { ...dispatch, bindings: boundOf(program, resources) };
        const result = await this.runner.dispatch(program, bound, { signal: running.signal });
        if (running.signal.aborted) return undefined;
        resultBytes += heldBytesOf(result.bindings) + (result.trace ? traceBytesOf(result.trace) : 0);
        if (resultBytes > REVISION_RESULT_BYTES_AT_MOST)
          throw new ComputeDispatchError([
            `expected a revision's results to hold at most ${REVISION_RESULT_BYTES_AT_MOST} bytes, found ${resultBytes}`,
          ]);
        for (const binding of result.bindings) resources.set(keyOf(binding), binding);
        results.push(result);
      }
    } catch (error) {
      if (running.signal.aborted && isAbort(error)) return undefined;
      throw error;
    }
    const kept = boundOf(program, resources);
    this.resources = new Map(kept.map((binding) => [keyOf(binding), binding]));
    return this.settle(number, { revision: number, program, results, resources: kept });
  }

  /** Stops the running revision and the runner's workers, and forgets every resource. */
  release(): void {
    this.running?.abort();
    this.running = undefined;
    this.revision++;
    this.resources.clear();
    this.newest = undefined;
    this.runner.release();
  }

  private settle(number: number, outcome: ComputeOutcome): ComputeOutcome | undefined {
    if (number !== this.revision) return undefined;
    if (!outcome.refusal) this.newest = outcome;
    return outcome;
  }

  private compile(source: ComputeSource) {
    const known = this.compiled;
    if (known && isSameSource(known, source)) return { program: known.program };
    const includes = new Map<string, string | undefined>();
    const readInclude = (path: string) => {
      const text = source.readInclude?.(path);
      includes.set(path, text);
      return text;
    };
    const compilation = compileCompute({ ...source, readInclude });
    if (compilation.program) this.compiled = { source, includes, program: compilation.program };
    return compilation;
  }
}

function isSameSource(known: CompiledSource, source: ComputeSource): boolean {
  if (known.source.path !== source.path || known.source.text !== source.text) return false;
  if (known.source.version !== source.version) return false;
  for (const [path, text] of known.includes) if (source.readInclude?.(path) !== text) return false;
  return true;
}

/** The session's resources at the program's bindings, as one dispatch binds them. */
function boundOf(program: ComputeProgram, resources: ReadonlyMap<string, ComputeBinding>): ComputeBinding[] {
  return program.slots.flatMap((slot) => resources.get(keyOf(slot)) ?? []);
}
