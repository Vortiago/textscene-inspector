import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NO_EMISSIONS, type ParticleEmissions } from '../../shaders/particles/particleEmissions';
import { useSubEmitterClaim, useTakenEmissions } from './sceneSubEmitters';

const SUB = 'Root/Sub';
const OTHER_EMISSIONS: ParticleEmissions = { words: new Uint32Array(28), count: 1 };

type Publish = (emissions: ParticleEmissions) => void;

/** A parent emitter that claims `path` and hands its `publish` to the test. */
function Parent({ path, onPublish }: { path: string | null; onPublish: (publish: Publish) => void }) {
  onPublish(useSubEmitterClaim(path));
  return null;
}

/** The sub-emitter at `path`, which records each answer it takes. */
function Child({ path, taken }: { path: string; taken: unknown[] }) {
  taken.push(useTakenEmissions(path));
  return null;
}

const lastOf = (taken: unknown[]) => taken[taken.length - 1];

describe('sub-emitter claims', () => {
  it('holds a claimed sub-emitter pending until its parent hands over its emissions', async () => {
    const taken: unknown[] = [];
    let publish: Publish = () => undefined;
    await ReactThreeTestRenderer.create(
      <>
        <Parent path={SUB} onPublish={(each) => (publish = each)} />
        <Child path={SUB} taken={taken} />
      </>
    );
    const pending = lastOf(taken);
    await ReactThreeTestRenderer.act(async () => publish(NO_EMISSIONS));
    expect([pending, lastOf(taken)]).toEqual([null, NO_EMISSIONS]);
  });

  it("hands a sub-emitter the first claimant's emissions, as it mounted first (edge case)", async () => {
    const taken: unknown[] = [];
    let publishSecond: Publish = () => undefined;
    await ReactThreeTestRenderer.create(
      <>
        <Parent path={SUB} onPublish={() => undefined} />
        <Parent path={SUB} onPublish={(each) => (publishSecond = each)} />
        <Child path={SUB} taken={taken} />
      </>
    );
    await ReactThreeTestRenderer.act(async () => publishSecond(OTHER_EMISSIONS));
    expect(lastOf(taken)).toBeNull();
  });

  it('frees a sub-emitter once its last parent leaves', async () => {
    const taken: unknown[] = [];
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <Parent path={SUB} onPublish={() => undefined} />
        <Child path={SUB} taken={taken} />
      </>
    );
    await renderer.update(<Child path={SUB} taken={taken} />);
    expect(lastOf(taken)).toBeUndefined();
  });

  it('ignores emissions from an emitter that holds no claim (error case)', async () => {
    const taken: unknown[] = [];
    let publish: Publish = () => undefined;
    await ReactThreeTestRenderer.create(
      <>
        <Parent path={null} onPublish={(each) => (publish = each)} />
        <Child path={SUB} taken={taken} />
      </>
    );
    await ReactThreeTestRenderer.act(async () => publish(NO_EMISSIONS));
    expect(lastOf(taken)).toBeUndefined();
  });
});
