import {
  compileCompute,
  compileComputeStage,
  ComputeRunner,
  startComputeWorker,
} from '@textscene/three-godot-shaders';
import { runCaseWith, hexOfBytes } from './caseRun.mjs';

const api = { compileCompute, compileComputeStage };
const runner = new ComputeRunner({ createWorker: startComputeWorker });

/** A recorded case, each dispatch run on the package's compute workers. */
globalThis.runComputeCase = (spec) =>
  runCaseWith(api, spec, (program, dispatch) => runner.dispatch(program, dispatch));

const sha256 = async (buffer) => hexOfBytes(await crypto.subtle.digest('SHA-256', buffer));

/** Times a new runner's first dispatch, which starts its workers, then `samples` after `warmups`. */
globalThis.timeComputeDispatch = async ({ text, groups, bytes, workers, warmups, samples }) => {
  const { program, refusal } = compileComputeStage({ path: 'benchmark.glsl', text });
  if (!program) throw new Error(refusal.message);
  const timed = new ComputeRunner({ createWorker: startComputeWorker, workers });
  const dispatch = {
    groups: [groups, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(bytes) }],
  };
  const run = async () => {
    const started = performance.now();
    const result = await timed.dispatch(program, dispatch);
    return { ms: performance.now() - started, result };
  };
  try {
    const first = await run();
    for (let index = 0; index < warmups; index++) await run();
    const ms = [];
    const hashes = new Set();
    for (let index = 0; index < samples; index++) {
      const { ms: sample, result } = await run();
      ms.push(sample);
      hashes.add(await sha256(result.bindings[0].buffer));
    }
    return {
      startupMs: first.ms,
      ms,
      hashes: [...hashes],
      path: first.result.path,
      reason: first.result.reason,
    };
  } finally {
    timed.release();
  }
};

globalThis.pageReady = true;
