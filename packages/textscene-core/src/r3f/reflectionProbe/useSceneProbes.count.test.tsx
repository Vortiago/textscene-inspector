import { describe } from 'vitest';
import { describeHeldElements } from '../testing/heldElements';
import { ReflectionProbeObject } from './reflectionProbeObject';
import { sceneProbeCount, useSceneProbes } from './useSceneProbes';

function Holder() {
  useSceneProbes();
  return null;
}

describe('sceneProbeCount', () => {
  describeHeldElements(Holder, ReflectionProbeObject, sceneProbeCount);
});
