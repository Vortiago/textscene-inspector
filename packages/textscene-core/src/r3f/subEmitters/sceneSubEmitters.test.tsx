import { describe, expect, it } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { NO_EMISSIONS, type ParticleEmissions } from '../../shaders/particles/particleEmissions';
import { NodePathProvider } from '../contexts/NodePathContext';
import { TreeOrderProvider, type TreeOrder } from '../contexts/TreeOrderContext';
import {
  useFrameEmissionsTake,
  useSubEmitterClaim,
  useTakenEmissions,
  type SubEmitterClaim,
} from './sceneSubEmitters';

const SUB = 'Root/Sub';
const OTHER_EMISSIONS: ParticleEmissions = { words: new Uint32Array(28), count: 1 };

type Publish = (emissions: ParticleEmissions) => void;

const emissionsAt = (count: number): ParticleEmissions => ({ words: new Uint32Array(28), count });

/** A parent emitter that claims `path` and hands its `publish` to the test. */
function Parent({ path, onPublish }: { path: string | null; onPublish: (publish: Publish) => void }) {
  onPublish(useSubEmitterClaim(path).publish);
  return null;
}

function Child({ path, taken }: { path: string; taken: unknown[] }) {
  taken.push(useTakenEmissions(path));
  return null;
}

/** A node at `order` in tree order. */
function At({ order, children }: { order: TreeOrder; children: React.ReactNode }) {
  return <TreeOrderProvider order={order}>{children}</TreeOrderProvider>;
}

/** One parent at each of `parentOrders` and the sub-emitter at `subOrder`; parent i publishes count i + 1. */
async function takenFrom(parentOrders: TreeOrder[], subOrder: TreeOrder) {
  const taken: unknown[] = [];
  const publishes: Publish[] = [];
  await ReactThreeTestRenderer.create(
    <>
      {parentOrders.map((order, index) => (
        <At key={index} order={order}>
          <Parent path={SUB} onPublish={(each) => (publishes[index] = each)} />
        </At>
      ))}
      <At order={subOrder}>
        <Child path={SUB} taken={taken} />
      </At>
    </>
  );
  await ReactThreeTestRenderer.act(async () =>
    publishes.forEach((publish, index) => publish(emissionsAt(index + 1)))
  );
  return (lastOf(taken) as ParticleEmissions).count;
}

const lastOf = (taken: unknown[]) => taken[taken.length - 1];

describe('sub-emitter claims', () => {
  it('takes the last participating parent until the nearer one processes its first frame', async () => {
    const taken: unknown[] = [];
    const parents: SubEmitterClaim[] = [];
    function Source({ index }: { index: number }) {
      parents[index] = useSubEmitterClaim(SUB);
      return null;
    }
    const renderer = await ReactThreeTestRenderer.create(
      <>
        <At order={[0]}>
          <Source index={0} />
        </At>
        <At order={[1]}>
          <Source index={1} />
        </At>
        <At order={[2]}>
          <Child path={SUB} taken={taken} />
        </At>
      </>
    );
    await ReactThreeTestRenderer.act(async () => {
      parents[0]!.defer();
      parents[1]!.defer();
    });
    expect(lastOf(taken)).toBeUndefined();
    await ReactThreeTestRenderer.act(async () => parents[0]!.publish(OTHER_EMISSIONS));
    expect(lastOf(taken)).toBe(OTHER_EMISSIONS);
    await ReactThreeTestRenderer.act(async () => parents[1]!.publish(NO_EMISSIONS));
    expect(lastOf(taken)).toBe(NO_EMISSIONS);
    await ReactThreeTestRenderer.act(async () => parents[1]!.defer());
    expect(lastOf(taken)).toBe(NO_EMISSIONS);
    await renderer.unmount();
  });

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

  it('takes the parent nearest before the sub-emitter in tree order', async () => {
    expect(await takenFrom([[0], [2]], [1])).toBe(1);
  });

  it('takes the last parent in tree order when none comes before the sub-emitter', async () => {
    expect(await takenFrom([[1], [2]], [0])).toBe(2);
  });

  it('takes the nearest before of three parents, whatever order they mounted in', async () => {
    expect(await takenFrom([[3], [0], [1]], [2])).toBe(3);
  });

  it('takes the last of three parents in tree order when all follow the sub-emitter', async () => {
    expect(await takenFrom([[2], [4], [3]], [0])).toBe(2);
  });

  it('re-renders a sub-emitter only for a change of its own path', async () => {
    const taken: unknown[] = [];
    let publishOther: Publish = () => undefined;
    await ReactThreeTestRenderer.create(
      <>
        <Parent path="Root/Other" onPublish={(each) => (publishOther = each)} />
        <Child path={SUB} taken={taken} />
      </>
    );
    const rendersBefore = taken.length;
    await ReactThreeTestRenderer.act(async () => publishOther(OTHER_EMISSIONS));
    expect(taken).toHaveLength(rendersBefore);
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

  it('keeps the emissions it holds when the parent moves in tree order', async () => {
    const taken: unknown[] = [];
    let publish: Publish = () => undefined;
    const tree = (parentOrder: TreeOrder) => (
      <>
        <At order={parentOrder}>
          <Parent path={SUB} onPublish={(each) => (publish = each)} />
        </At>
        <At order={[5]}>
          <Child path={SUB} taken={taken} />
        </At>
      </>
    );
    const renderer = await ReactThreeTestRenderer.create(tree([0]));
    await ReactThreeTestRenderer.act(async () => publish(OTHER_EMISSIONS));
    await renderer.update(tree([1]));
    expect(lastOf(taken)).toBe(OTHER_EMISSIONS);
  });

  it('hands no emissions to emitters that emit into each other, as neither emits on its own (edge case)', async () => {
    const taken: unknown[] = [];
    await ReactThreeTestRenderer.create(
      <>
        <NodePathProvider path="Root/A">
          <Parent path="Root/B" onPublish={() => undefined} />
          <Child path="Root/A" taken={[]} />
        </NodePathProvider>
        <NodePathProvider path="Root/B">
          <Parent path="Root/A" onPublish={() => undefined} />
          <Child path="Root/B" taken={taken} />
        </NodePathProvider>
      </>
    );
    expect(lastOf(taken)).toBe(NO_EMISSIONS);
  });
});

type Take = (max: number) => ParticleEmissions | null;

/** A parent that claims `SUB` and a sub-emitter at `SUB`, each handing its frame call to the test. */
async function frameChannel() {
  let claim: SubEmitterClaim | undefined;
  let take: Take | undefined;
  function FrameParent() {
    claim = useSubEmitterClaim(SUB);
    return null;
  }
  function FrameChild() {
    take = useFrameEmissionsTake(SUB);
    return null;
  }
  await ReactThreeTestRenderer.create(
    <>
      <FrameParent />
      <FrameChild />
    </>
  );
  return { pushFrame: claim!.pushFrame, publish: claim!.publish, take: take! };
}

/** `count` emissions of one word each, numbered from `first`. */
const numbered = (first: number, count: number): ParticleEmissions => ({
  words: Uint32Array.from({ length: count }, (_, index) => first + index),
  count,
});

describe('frame emissions', () => {
  it("hands a sub-emitter the emissions of its parent's frames since it last took them", async () => {
    const { pushFrame, take } = await frameChannel();
    pushFrame(numbered(1, 1), 10);
    pushFrame(numbered(2, 2), 10);
    expect(take(10)).toEqual(numbered(1, 3));
  });

  it('hands each frame over once', async () => {
    const { pushFrame, take } = await frameChannel();
    pushFrame(numbered(1, 1), 10);
    take(10);
    expect(take(10)).toBeNull();
  });

  it("keeps no more than the sub-emitter's amount, first in first kept (edge case)", async () => {
    const { pushFrame, take } = await frameChannel();
    pushFrame(numbered(1, 3), 10);
    expect(take(2)).toEqual(numbered(1, 2));
  });

  it("drops the frames of a parent's earlier run once it publishes a new settle", async () => {
    const { pushFrame, publish, take } = await frameChannel();
    pushFrame(numbered(1, 1), 10);
    await ReactThreeTestRenderer.act(async () => publish(NO_EMISSIONS));
    expect(take(10)).toBeNull();
  });

  it('hands over empty emissions from a frame that emitted none', async () => {
    const { pushFrame, take } = await frameChannel();
    pushFrame(NO_EMISSIONS, 10);
    pushFrame(NO_EMISSIONS, 10);
    expect(take(10)).toBe(NO_EMISSIONS);
    expect(take(10)).toBeNull();
  });

  it("holds no more than the sub-emitter's amount while no take comes (edge case)", async () => {
    const { pushFrame, take } = await frameChannel();
    pushFrame(numbered(1, 2), 3);
    pushFrame(numbered(3, 2), 3);
    expect(take(10)).toEqual(numbered(1, 3));
  });

  it('hands nothing to a path that no parent claims (error case)', async () => {
    let take: Take | undefined;
    function Lonely() {
      take = useFrameEmissionsTake('Root/Nobody');
      return null;
    }
    await ReactThreeTestRenderer.create(<Lonely />);
    expect(take!(10)).toBeNull();
  });
});
