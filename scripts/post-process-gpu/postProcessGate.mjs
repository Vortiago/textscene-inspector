#!/usr/bin/env node
import { runGpuGate } from '../gpuGate.mjs';
import { postProcessFailures } from './postProcessChecks.mjs';

await runGpuGate({
  name: 'post-process-gpu',
  harness: 'postProcessGpu',
  root: import.meta.dirname,
  entry: 'postProcessSamples',
  failuresOf: postProcessFailures,
});
