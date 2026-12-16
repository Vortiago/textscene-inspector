/** Each `path#name` that a test covers through the package's entry point, with the reason above it. */
export const EXPORTS_TESTED_ELSEWHERE = [
  // package.e2e.test.ts and the compute consumer page run these through @textscene/three-godot-shaders.
  'packages/textscene-core/src/shaders/compute/webgl2/webgl2Compute.ts#Webgl2Compute',
  'packages/textscene-core/src/shaders/compute/worker/bundledComputeWorker.ts#startComputeWorker',
];
