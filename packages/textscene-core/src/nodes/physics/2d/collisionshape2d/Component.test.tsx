import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { drawnMeshes } from '../shared/debugDrawing.testkit';
import { CollisionShape2D } from './Component';
import { parseCollisionShape2D } from './parser';
import { SceneResourcesProvider } from '../../../../r3f/SceneResourcesContext';
import { ViewShowProvider } from '../../../../r3f/viewShow/ViewShowContext';
import {
  animatedValueKey,
  AnimatedValueProvider,
  useAnimatedValueRegistry,
  type AnimatedValueRegistry,
} from '../../../../r3f/contexts/AnimatedValueContext';
import { NodePathProvider } from '../../../../r3f/contexts/NodePathContext';
import { ResourceLoaderProvider } from '../../../../resources/ResourceLoaderContext';
import { loaderServing } from '../../../../resources/testing/servingResourceLoader';
import { settleLoads } from '../../../../r3f/testing/settleLoads';
import { resourceFileText } from '../../../../testing/subResource';
import type { TscnInternalResource, TscnNode } from '../../../../parser/types';
import { settleSlots } from '../../../../r3f/canvasShader/slotProps.testkit';

vi.mock('../../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const outlines = () => drawnMeshes().filter((command) => command.arrays.primitive === 'lines');
const fills = () => drawnMeshes().filter((command) => command.arrays.primitive === 'triangles');

const rectShape: TscnInternalResource = {
  id: 'RectangleShape2D_1',
  type: 'RectangleShape2D',
  data: { size: 'Vector2(40, 60)' },
};
const circleShape: TscnInternalResource = {
  id: 'CircleShape2D_1',
  type: 'CircleShape2D',
  data: { radius: '15' },
};
const capsuleShape: TscnInternalResource = {
  id: 'CapsuleShape2D_1',
  type: 'CapsuleShape2D',
  data: { radius: '10', height: '30' },
};

const heading = { type: 'node' as const, attributes: { type: 'CollisionShape2D', name: 'Col' } };

function makeNode(shapeRef: string | undefined, extra: Record<string, string> = {}): TscnNode {
  const properties = parseCollisionShape2D(heading, shapeRef ? { shape: shapeRef, ...extra } : extra);
  return { rawProperties: {}, name: 'Col', type: 'CollisionShape2D', children: [], properties };
}

async function render(
  showCollisions: boolean,
  resources: TscnInternalResource[],
  shapeRef: string | undefined,
  extra: Record<string, string> = {}
) {
  const renderer = await ReactThreeTestRenderer.create(
    <ViewShowProvider show={{ collisions: showCollisions }}>
      <SceneResourcesProvider internalResources={resources}>
        <CollisionShape2D node={makeNode(shapeRef, extra)} />
      </SceneResourcesProvider>
    </ViewShowProvider>
  );
  await settleSlots();
  return renderer;
}

async function renderFromFile(shape: TscnInternalResource) {
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={loaderServing({ 'res://shape.tres': resourceFileText(shape) })}>
      <ViewShowProvider show={{ collisions: true }}>
        <SceneResourcesProvider externalResources={[{ id: '1', type: shape.type, path: 'res://shape.tres' }]}>
          <CollisionShape2D node={makeNode('ExtResource("1")')} />
        </SceneResourcesProvider>
      </ViewShowProvider>
    </ResourceLoaderProvider>
  );
  await settleLoads();
  return renderer;
}

describe('<CollisionShape2D> with its shape in a file', () => {
  it('renders the outline once the file loads', async () => {
    await renderFromFile(rectShape);

    expect(outlines()).toHaveLength(1);
  });

  it('renders nothing for a file that is not a Shape2D', async () => {
    await renderFromFile({ id: 'c', type: 'Curve2D', data: {} });

    expect(outlines()).toHaveLength(0);
  });
});

describe('<CollisionShape2D> shape', () => {
  it('renders NO geometry when showCollisions is off (default)', async () => {
    await render(false, [rectShape], 'SubResource("RectangleShape2D_1")');
    expect(outlines()).toHaveLength(0);
  });

  it('renders a rectangle outline when showCollisions is on', async () => {
    await render(true, [rectShape], 'SubResource("RectangleShape2D_1")');
    expect(outlines()).toHaveLength(1);
  });

  it('renders a circle outline', async () => {
    await render(true, [circleShape], 'SubResource("CircleShape2D_1")');
    expect(outlines()).toHaveLength(1);
  });

  it('renders a capsule outline', async () => {
    await render(true, [capsuleShape], 'SubResource("CapsuleShape2D_1")');
    expect(outlines()).toHaveLength(1);
  });

  it('renders nothing when the shape reference is absent', async () => {
    await render(true, [], undefined);
    expect(outlines()).toHaveLength(0);
  });

  it('renders children regardless of the shape', async () => {
    const renderer = await ReactThreeTestRenderer.create(
      <ViewShowProvider show={{ collisions: false }}>
        <SceneResourcesProvider internalResources={[]}>
          <CollisionShape2D node={makeNode(undefined)}>
            <mesh name="child" />
          </CollisionShape2D>
        </SceneResourcesProvider>
      </ViewShowProvider>
    );
    expect(renderer.scene.findByProps({ name: 'child' })).toBeDefined();
  });
});

const segmentShape: TscnInternalResource = {
  id: 'SegmentShape2D_1',
  type: 'SegmentShape2D',
  data: { a: 'Vector2(0, 0)', b: 'Vector2(30, 40)' },
};

describe('<CollisionShape2D> shape layers', () => {
  it('fills a rectangle and outlines it, as Godot draws a polygon shape', async () => {
    await render(true, [rectShape], 'SubResource("RectangleShape2D_1")');

    expect(fills()).toHaveLength(1);
    expect(outlines()).toHaveLength(1);
  });

  it('draws a segment as a stroke alone, with no outline', async () => {
    await render(true, [segmentShape], 'SubResource("SegmentShape2D_1")');

    expect(drawnMeshes()).toHaveLength(1);
    expect(outlines()).toHaveLength(0);
  });

  it('draws the fill at the alpha of the debug colour, 0.42 by default', async () => {
    await render(true, [rectShape], 'SubResource("RectangleShape2D_1")');

    expect(fills()[0]!.arrays.colors[0]!.a).toBeCloseTo(0.42, 6);
  });

  it('draws a disabled shape grey at half the alpha', async () => {
    await render(true, [rectShape], 'SubResource("RectangleShape2D_1")', { disabled: 'true' });
    const colour = fills()[0]!.arrays.colors[0]!;

    expect(colour.a).toBeCloseTo(0.21, 6);
    expect(colour.r).toBeCloseTo(colour.g, 6);
  });

  it.each(['false', 'true'])('follows a driven `disabled` over the authored %s', async (disabled) => {
    let animated: AnimatedValueRegistry;
    function Observer() {
      animated = useAnimatedValueRegistry()!;
      return null;
    }
    await ReactThreeTestRenderer.create(
      <ViewShowProvider show={{ collisions: true }}>
        <SceneResourcesProvider internalResources={[rectShape]}>
          <AnimatedValueProvider>
            <Observer />
            <NodePathProvider path="Body/Col">
              <CollisionShape2D node={makeNode('SubResource("RectangleShape2D_1")', { disabled })} />
            </NodePathProvider>
          </AnimatedValueProvider>
        </SceneResourcesProvider>
      </ViewShowProvider>
    );
    const alphaAt = async (driven: number) => {
      await ReactThreeTestRenderer.act(async () =>
        animated.set(animatedValueKey('Body/Col', 'disabled'), [driven])
      );
      await settleSlots();
      return fills()[0]!.arrays.colors[0]!.a;
    };

    expect(await alphaAt(1)).toBeCloseTo(0.21, 6);
    expect(await alphaAt(0)).toBeCloseTo(0.42, 6);
  });

  it('adds the one-way arrow after the shape', async () => {
    await render(true, [rectShape], 'SubResource("RectangleShape2D_1")', { one_way_collision: 'true' });

    expect(fills()).toHaveLength(2);
  });

  it('draws the one-way arrow over the outline of the shape', async () => {
    await render(true, [rectShape], 'SubResource("RectangleShape2D_1")', { one_way_collision: 'true' });
    const drawn = drawnMeshes();

    expect(drawn.indexOf(fills()[1]!)).toBeGreaterThan(drawn.indexOf(outlines()[0]!));
  });
});
