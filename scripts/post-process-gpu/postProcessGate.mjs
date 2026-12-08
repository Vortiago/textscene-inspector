#!/usr/bin/env node
/** `pnpm test:gpu`: runs Godot's lowered post-process passes in headless Chromium and checks what they stored. */
import { runGpuGate } from '../gpuGate.mjs';
import { postProcessFailures } from './postProcessChecks.mjs';

await runGpuGate({
  name: 'post-process-gpu',
  harness: 'postProcessGpu',
  root: import.meta.dirname,
  entry: 'postProcessSamples',
  failuresOf: postProcessFailures,
});
