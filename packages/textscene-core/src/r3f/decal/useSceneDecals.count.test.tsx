import { describe } from 'vitest';
import { describeHeldElements } from '../testing/heldElements';
import { DecalObject } from './decalObject';
import { sceneDecalCount, useSceneDecals } from './useSceneDecals';

function Holder() {
  useSceneDecals();
  return null;
}

describe('sceneDecalCount', () => {
  describeHeldElements(Holder, DecalObject, sceneDecalCount);
});
