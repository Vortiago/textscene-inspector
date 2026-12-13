import { equalityFailure } from './mountFailures.mjs';

const UNDRAWN = [
  {
    path: '/root/Root/Sign',
    meshTypes: ['FutureMesh'],
    isEmptyShape: false,
    shaderErrors: [],
    hasNoComponent: false,
  },
];

/** Godot 4.6.3's editor monitor on the counted scene, from `Viewport.get_render_info` in Compatibility. */
const GODOT_PLAIN = { objects: 3, primitives: 4248, hasTimings: false };

// The box and sphere each cast in three of the four splits, or once in the single split.
const GODOT_SPLITS = { ...GODOT_PLAIN, objects: 9 };
const GODOT_SINGLE = { ...GODOT_PLAIN, objects: 5 };

/** @param {import('./app/statusChecks').StatusCheckResults} results */
export function statusFailures({
  statusSettled,
  settled,
  undrawn,
  heardTextureBuild,
  settledAfterWrite,
  idleCalls,
  fps,
  plain,
  shadowed,
  oneSplit,
}) {
  return [
    ...equalityFailure('status().settled once settled', settled, statusSettled),
    ...equalityFailure('status().undrawn', UNDRAWN, undrawn),
    ...(heardTextureBuild
      ? []
      : ['onStatusChange: expected a call that counts the NoiseTexture2D build, got none']),
    ...(settledAfterWrite[0] === null && settledAfterWrite.at(-1)
      ? []
      : [
          `onStatusChange after a write: expected pending, then settled, got ${JSON.stringify(settledAfterWrite)}`,
        ]),
    ...equalityFailure('onStatusChange calls of an idle view that measures its frames', 0, idleCalls),
    ...(fps !== null && fps > 0 ? [] : [`status().frame: expected an FPS over 0, got ${fps}`]),
    ...equalityFailure('status().frame of the counted scene', GODOT_PLAIN, plain),
    ...equalityFailure('counted scene with four shadow splits', GODOT_SPLITS, shadowed),
    ...equalityFailure('counted scene with one shadow split', GODOT_SINGLE, oneSplit),
  ].map((failure) => `status: ${failure}`);
}
