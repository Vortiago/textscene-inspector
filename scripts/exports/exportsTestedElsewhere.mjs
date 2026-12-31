/** Each `path#name` that a test covers through the package's entry point, with the reason above it. */
export const EXPORTS_TESTED_ELSEWHERE = [
  // package.e2e.test.ts and the compute consumer page run these through @textscene/three-godot-shaders.
  'packages/textscene-core/src/shaders/compute/webgl2/webgl2Compute.ts#Webgl2Compute',
  'packages/textscene-core/src/shaders/compute/worker/bundledComputeWorker.ts#startComputeWorker',
  // GlbBoneGizmos.test.tsx mounts it through the scene, whose GLB load makes the joints it draws.
  'packages/textscene-core/src/r3f/internal/glb-scene-root/GlbBoneGizmos.tsx#GlbBoneGizmos',
  // SeatedCollision.test.tsx mounts it through each shape, whose scene gives it a skeleton.
  'packages/textscene-core/src/nodes/3d/skeleton/springbonecollision3d/SeatedCollision.tsx#SeatedCollision',
];
