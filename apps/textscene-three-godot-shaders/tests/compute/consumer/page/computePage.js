import { WebGLRenderer } from 'three';
import {
  compileCompute,
  compileComputeStage,
  ComputeRunner,
  ComputeSession,
  startComputeWorker,
  Webgl2Compute,
} from '@textscene/three-godot-shaders';
import { runCaseWith, hexOfBytes } from './caseRun.mjs';
import { liveFailures } from './liveScenario.js';

const api = { compileCompute, compileComputeStage };
const onWorkers = new ComputeRunner({ createWorker: startComputeWorker });
const withGpu = new ComputeRunner({
  createWorker: startComputeWorker,
  gpu: new Webgl2Compute(new WebGLRenderer({ canvas: document.createElement('canvas') })),
});

/** A recorded case on the package's compute workers, or as WebGL2 draws where they run the program whole. */
globalThis.runComputeCase = (spec, isGpu) => {
  const runner = isGpu ? withGpu : onWorkers;
  return runCaseWith(api, spec, (program, dispatch) => runner.dispatch(program, dispatch));
};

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

/** Times a dispatch of `text` over a zeroed rgba32f image of `side` texels a side, on workers or WebGL2. */
globalThis.timeImageDispatch = async ({ text, side, isGpu, warmups, samples }) => {
  const { program, refusal } = compileComputeStage({ path: 'image.glsl', text });
  if (!program) throw new Error(refusal.message);
  const gpu = isGpu
    ? new Webgl2Compute(new WebGLRenderer({ canvas: document.createElement('canvas') }))
    : undefined;
  const timed = new ComputeRunner({ createWorker: startComputeWorker, gpu });
  const image = {
    width: side,
    height: side,
    format: 'DATA_FORMAT_R32G32B32A32_SFLOAT',
    bytes: new ArrayBuffer(side * side * 16),
  };
  const dispatch = { groups: [side / 8, side / 8, 1], bindings: [{ set: 0, binding: 0, image }] };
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
      hashes.add(await sha256(result.bindings[0].image.bytes));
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

/** The live scenarios on workers, then with WebGL2 offered. */
globalThis.runLiveScenarios = async () => {
  const onCpu = await liveFailures(
    { ComputeSession },
    () => new ComputeRunner({ createWorker: startComputeWorker })
  );
  const gpu = new Webgl2Compute(new WebGLRenderer({ canvas: document.createElement('canvas') }));
  const onGpu = await liveFailures(
    { ComputeSession },
    () => new ComputeRunner({ createWorker: startComputeWorker, gpu })
  );
  return [...onCpu, ...onGpu.map((failure) => `${failure} (WebGL2 offered)`)];
};

globalThis.pageReady = true;
