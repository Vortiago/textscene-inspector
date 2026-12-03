import { describe, expect, it } from 'vitest';
import { NO_EMISSIONS } from '../../shaders/particles/particleEmissions';
import { SceneSubEmitters } from './sceneSubEmitters';

const SUB = 'Root/Sub';

describe('SceneSubEmitters', () => {
  it('holds a claimed sub-emitter pending until its parent hands over its emissions', () => {
    const subEmitters = new SceneSubEmitters();
    const parent = {};
    subEmitters.claim(SUB, parent);
    const pending = subEmitters.taken(SUB);
    subEmitters.publish(SUB, parent, NO_EMISSIONS);
    expect([pending, subEmitters.taken(SUB)]).toEqual([null, NO_EMISSIONS]);
  });

  it("hands a sub-emitter the first claimant's emissions, as it mounted first (edge case)", () => {
    const subEmitters = new SceneSubEmitters();
    const [first, second] = [{}, {}];
    subEmitters.claim(SUB, first);
    subEmitters.claim(SUB, second);
    subEmitters.publish(SUB, second, { words: new Uint32Array(28), count: 1 });
    expect(subEmitters.taken(SUB)).toBeNull();
  });

  it('frees a sub-emitter once its last parent leaves', () => {
    const subEmitters = new SceneSubEmitters();
    const parent = {};
    subEmitters.claim(SUB, parent);
    subEmitters.release(SUB, parent);
    expect(subEmitters.taken(SUB)).toBeUndefined();
  });

  it('tells a reader of every change', () => {
    const subEmitters = new SceneSubEmitters();
    let changes = 0;
    subEmitters.subscribe(() => changes++);
    subEmitters.claim(SUB, {});
    expect([changes, subEmitters.snapshot()]).toEqual([1, 1]);
  });

  it('ignores emissions from an emitter that holds no claim (error case)', () => {
    const subEmitters = new SceneSubEmitters();
    subEmitters.publish(SUB, {}, NO_EMISSIONS);
    expect(subEmitters.taken(SUB)).toBeUndefined();
  });
});
