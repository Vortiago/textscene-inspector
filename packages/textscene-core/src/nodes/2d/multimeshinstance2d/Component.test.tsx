/**
 * MultiMeshInstance2D draws its MultiMesh's mesh once for each instance to draw, through the canvas:
 * the instance transform and colour, the visible count, and the flipbook cell of the custom data.
 */
import { describe, expect, it, vi } from 'vitest';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { heading } from '../../../parser/testing/parserKit';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { subResource } from '../../../testing/subResource';
import { MultiMeshInstance2D } from './Component';
import { parseMultiMeshInstance2D } from './parser';
import { mountedSlots } from '../../../r3f/canvasShader/slotProps.testkit';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const QUAD = subResource('QuadMesh', 'Quad', { size: 'Vector2(10, 10)' });

/** A 2D buffer transform at (x, y): `[xx, xy, 0, ox, yx, yy, 0, oy]`. */
const at = (x: number, y: number) => [1, 0, 0, x, 0, 1, 0, y];

function multiMesh(data: Record<string, string>): TscnInternalResource {
  return subResource('MultiMesh', 'MM', { mesh: 'SubResource("Quad")', ...data });
}

function buffer(values: number[]): string {
  return `PackedFloat32Array(${values.join(', ')})`;
}

function multiMeshNode(raw: Record<string, string>): TscnNode {
  return {
    rawProperties: raw,
    name: 'M',
    type: 'MultiMeshInstance2D',
    children: [],
    properties: parseMultiMeshInstance2D(heading('MultiMeshInstance2D', { name: 'M' }), raw),
  };
}

async function render(raw: Record<string, string>, resources: TscnInternalResource[]) {
  const fake = createFakeResourceLoader();
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider internalResources={[QUAD, ...resources]}>
        <MultiMeshInstance2D node={multiMeshNode(raw)}>
          <group name="Child" />
        </MultiMeshInstance2D>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await ReactThreeTestRenderer.act(async () => {});
  return renderer;
}

const MULTIMESH = { multimesh: 'SubResource("MM")' };

/** The multimesh command the item asks its canvas shader slot to draw, if any. */
function drawnMultiMesh() {
  const [command] = mountedSlots().flatMap(({ commands }) => commands);
  return command?.kind === 'multimesh' ? command : null;
}

/** How many instances the item draws once it renders `resources`. */
async function drawnCountOf(resources: TscnInternalResource[]): Promise<number> {
  await render(MULTIMESH, resources);
  return drawnMultiMesh()?.instances.count ?? 0;
}

describe('MultiMeshInstance2D draws nothing', () => {
  it('with no multimesh, and its children still draw', async () => {
    const renderer = await render({}, []);

    expect(mountedSlots()).toHaveLength(0);
    expect(renderer.scene.findAll((node) => node.instance.name === 'Child')).toHaveLength(1);
  });

  it('with a MultiMesh that has no mesh', async () => {
    const bare = subResource('MultiMesh', 'MM', { instance_count: '1', buffer: buffer(at(0, 0)) });

    expect(await drawnCountOf([bare])).toBe(0);
  });

  it('for a 3D transform format (renderer_canvas_render_rd.cpp:2775-2777)', async () => {
    const threeD = multiMesh({
      transform_format: '1',
      instance_count: '1',
      buffer: buffer([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]),
    });

    expect(await drawnCountOf([threeD])).toBe(0);
  });

  it('for zero instances', async () => {
    expect(await drawnCountOf([multiMesh({ instance_count: '0' })])).toBe(0);
  });

  it('for a visible count of 0', async () => {
    const hidden = multiMesh({ instance_count: '1', visible_instance_count: '0', buffer: buffer(at(0, 0)) });

    expect(await drawnCountOf([hidden])).toBe(0);
  });
});

describe('MultiMeshInstance2D draws', () => {
  it('the mesh once for each instance, under its transform', async () => {
    const two = multiMesh({ instance_count: '2', buffer: buffer([...at(100, 0), ...at(0, 50)]) });
    await render(MULTIMESH, [two]);
    const drawn = drawnMultiMesh()!;

    expect(drawn.instances.count).toBe(2);
    const xs = drawn.arrays.points.map(({ x }) => x);
    const ys = drawn.arrays.points.map(({ y }) => y);
    expect([Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]).toEqual([-5, 5, -5, 5]);
  });

  it('only as many instances as the visible count', async () => {
    const three = multiMesh({
      instance_count: '3',
      visible_instance_count: '2',
      buffer: buffer([...at(0, 0), ...at(1, 0), ...at(2, 0)]),
    });

    expect(await drawnCountOf([three])).toBe(2);
  });

  it('with the instance colour', async () => {
    const coloured = multiMesh({
      use_colors: 'true',
      instance_count: '1',
      buffer: buffer([...at(0, 0), 1, 0, 0, 0.5]),
    });
    await render(MULTIMESH, [coloured]);

    expect(drawnMultiMesh()?.instances.usesColors).toBe(true);
  });
});
