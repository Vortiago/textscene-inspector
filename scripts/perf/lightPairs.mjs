import { deepStrictEqual } from 'node:assert';

/** Consume each step before advancing. The mixed steps also prepare the lights for the cluster draws. */
export function* lightPairSteps(THREE, pairing, lights, surfaces) {
  const { pairedLightsOf, pairedLightsOfFlags, RenderLightPairs } = pairing;
  // A --source checkout can predate the per-box bit flags.
  const preparedLights = pairedLightsOfFlags
    ? (pairs, box) => pairedLightsOfFlags(pairs.flagsForBox(box, 1))
    : (pairs, box) => pairs.forBox(box, 1);
  function pair(prepared) {
    prepared?.update(lights);
    let score = 0;
    for (const box of surfaces) {
      const flags = prepared ? preparedLights(prepared, box) : pairedLightsOf(lights, box, 1);
      score += Number(flags.hasProjector) + 2 * Number(flags.hasSoftShadows);
    }
    return score;
  }
  yield { name: 'pair plain lights', step: () => pair() };
  for (let i = 0; i < lights.length; i += 4) {
    lights[i].size = 0.2;
    lights[i + 1].projectorRect = new THREE.Vector4(0, 0, 1, 1);
  }
  yield { name: 'pair mixed lights', step: () => pair() };
  // A comparison checkout may only have the package entry point.
  if (RenderLightPairs) {
    const pairs = new RenderLightPairs();
    pairs.update(lights);
    for (const box of surfaces) deepStrictEqual(preparedLights(pairs, box), pairedLightsOf(lights, box, 1));
    yield { name: 'pair mixed lights per render', step: () => pair(pairs) };
  }
}
