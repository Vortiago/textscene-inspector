/**
 * MeshInstance2D draws its mesh through the canvas: x and y with y down, the texture and the vertex
 * colour multiplied with the item's modulate, and nothing for a mesh Godot builds no surface for.
 */
import { describe, expect, it, vi } from 'vitest';
import './index';
import {
  canvasTexture,
  CANVAS_TEXTURE_REF,
  FLAT_GREY_REF,
  renderOnLitCanvas,
} from '../../../r3f/testing/canvasTextureLighting';
import { mountedSlots, onlySlot, settleSlots } from '../../../r3f/canvasShader/slotProps.testkit';
import * as THREE from 'three';
import ReactThreeTestRenderer from '@react-three/test-renderer';
import { heading, parsedNode } from '../../../parser/testing/parserKit';
import type { TscnInternalResource, TscnNode } from '../../../parser/types';
import { useUndrawnMeshTypes } from '../../../r3f/testing/undrawnStatus';
import { ViewStatusProvider } from '../../../r3f/viewStatus/ViewStatusContext';
import { NodePathProvider } from '../../../r3f/contexts/NodePathContext';
import { SceneResourcesProvider } from '../../../r3f/SceneResourcesContext';
import { ResourceLoaderProvider } from '../../../resources/ResourceLoaderContext';
import {
  colouredQuadSurface,
  quad2DVerticesSurface,
  wallQuadSurfaces,
} from '../../../resources/testing/arrayMeshSurfaces';
import { createFakeResourceLoader } from '../../../resources/testing/createFakeResourceLoader';
import { subResource } from '../../../testing/subResource';
import { MeshInstance2D } from './Component';
import { parseMeshInstance2D } from './parser';

vi.mock('../../../r3f/canvasShader/CanvasShaderSlot', async () =>
  (await import('../../../r3f/canvasShader/slotProps.testkit')).recordingSlotModule()
);

const TEXTURE_PATH = 'res://marker.png';

const QUAD = subResource('QuadMesh', 'Quad', { size: 'Vector2(100, 100)' });

function arrayMesh(surface: string): TscnInternalResource {
  return subResource('ArrayMesh', 'Array', { _surfaces: `[${surface}]` });
}

function meshNode(raw: Record<string, string>): TscnNode {
  return {
    rawProperties: {},
    name: 'M',
    type: 'MeshInstance2D',
    children: [],
    properties: parseMeshInstance2D(heading('MeshInstance2D', { name: 'M' }), raw),
  };
}

function UndrawnTypes() {
  return <group name={useUndrawnMeshTypes('Root/M').join(',')} />;
}

async function render(raw: Record<string, string>, resources: TscnInternalResource[] = [QUAD]) {
  const fake = createFakeResourceLoader();
  const marker = new THREE.Texture();
  (marker as unknown as { image: { width: number; height: number } }).image = { width: 64, height: 64 };
  fake.textures.seed(TEXTURE_PATH, marker);
  const renderer = await ReactThreeTestRenderer.create(
    <ResourceLoaderProvider loader={fake.loader}>
      <SceneResourcesProvider
        internalResources={resources}
        externalResources={[{ id: '1', type: 'Texture2D', path: TEXTURE_PATH }]}
      >
        <ViewStatusProvider>
          <NodePathProvider path="Root/M">
            <MeshInstance2D node={meshNode(raw)}>
              <group name="Child" />
            </MeshInstance2D>
          </NodePathProvider>
          <UndrawnTypes />
        </ViewStatusProvider>
      </SceneResourcesProvider>
    </ResourceLoaderProvider>
  );
  await ReactThreeTestRenderer.act(async () => {});
  return renderer;
}

/** The vertex arrays of the first mesh command the item asks its canvas shader slot to draw. */
function drawnArrays() {
  const command = onlySlot().commands.find(({ kind }) => kind === 'mesh');
  if (command?.kind !== 'mesh') throw new Error('expected a mesh command');
  return command.arrays;
}

/** The corners of the drawn points, with -0 read as 0. */
function corners(): { min: number[]; max: number[] } {
  const { points } = drawnArrays();
  const xs = points.map(({ x }) => x + 0);
  const ys = points.map(({ y }) => y + 0);
  return { min: [Math.min(...xs), Math.min(...ys)], max: [Math.max(...xs), Math.max(...ys)] };
}

/** The primitive of each mesh command the item asks its canvas shader slot to draw, in order. */
function drawnPrimitives(): string[] {
  return onlySlot().commands.flatMap((command) =>
    command.kind === 'mesh' ? [command.arrays.primitive] : []
  );
}

describe('MeshInstance2D', () => {
  it('draws nothing with no mesh, and its children still draw', async () => {
    const renderer = await render({});

    expect(mountedSlots()).toHaveLength(0);
    expect(renderer.scene.findAll((node) => node.instance.name === 'Child')).toHaveLength(1);
  });

  it('draws nothing for a mesh type no slice builds, and reports it as undrawn', async () => {
    const renderer = await render({ mesh: 'SubResource("Odd")' }, [subResource('OddMesh', 'Odd')]);

    expect(mountedSlots()).toHaveLength(0);
    expect(renderer.scene.findAll((node) => node.instance.name === 'OddMesh')).toHaveLength(1);
  });

  it('draws a QuadMesh with +y down the canvas, at the item', async () => {
    await render({ mesh: 'SubResource("Quad")' });

    expect(corners()).toEqual({ min: [-50, -50], max: [50, 50] });
  });

  it('draws a 2D-vertex ArrayMesh at its x and y', async () => {
    await render({ mesh: 'SubResource("Array")' }, [arrayMesh(quad2DVerticesSurface())]);

    expect(corners()).toEqual({ min: [0, 0], max: [100, 100] });
  });

  it('draws white with no texture', async () => {
    await render({ mesh: 'SubResource("Quad")' });

    expect(onlySlot().texture).toBeNull();
    expect(drawnArrays().colors).toEqual([]);
  });

  it('carries the texture', async () => {
    await render({ mesh: 'SubResource("Quad")', texture: 'ExtResource("1")' });

    expect(onlySlot().texture).not.toBeNull();
  });

  it('hands the item modulate to the slot', async () => {
    await render({ mesh: 'SubResource("Quad")', modulate: 'Color(1, 0.5, 0.25, 1)' });

    expect(onlySlot().finalModulate).toEqual({ r: 1, g: 0.5, b: 0.25, a: 1 });
  });

  it('carries the vertex colours of an ArrayMesh', async () => {
    await render({ mesh: 'SubResource("Array")' }, [arrayMesh(colouredQuadSurface())]);

    expect(drawnArrays().colors.length).toBeGreaterThan(1);
  });

  it('reads no vertex colour from a mesh without one', async () => {
    await render({ mesh: 'SubResource("Quad")' });

    expect(drawnArrays().colors).toEqual([]);
  });
});

describe('MeshInstance2D with an ArrayMesh of other primitives', () => {
  const POINTS = { primitive: 0 };
  const LINES = { primitive: 1 };
  const LINE_STRIP = { primitive: 2 };

  function drawnBy(...surfaces: { primitive: number }[]) {
    return render({ mesh: 'SubResource("Array")' }, [
      subResource('ArrayMesh', 'Array', { _surfaces: wallQuadSurfaces(...surfaces) }),
    ]);
  }

  it('draws a points surface as points', async () => {
    await drawnBy(POINTS);
    expect(drawnPrimitives()).toEqual(['points']);
  });

  it('draws a lines surface as 1 px lines', async () => {
    await drawnBy(LINES);
    expect(drawnPrimitives()).toEqual(['lines']);
  });

  it('draws a line strip as 1 px lines', async () => {
    await drawnBy(LINE_STRIP);
    expect(drawnPrimitives()).toEqual(['lines']);
  });

  it('draws every surface of a mesh that holds a triangle, a point and a line surface', async () => {
    await drawnBy({ primitive: 3 }, POINTS, LINES);
    expect(drawnPrimitives()).toEqual(['triangles', 'points', 'lines']);
  });

  it('keeps a triangle between two lines even when the mesh grouped the lines together', async () => {
    await drawnBy(LINES, { primitive: 3 }, LINES);
    expect(drawnPrimitives()).toEqual(['lines', 'triangles', 'lines']);
  });
});

describe('MeshInstance2D with a CanvasTexture', () => {
  it('hands the slot the CanvasTexture its texture names', async () => {
    const mesh = parsedNode(
      { type: 'MeshInstance2D', name: 'M' },
      { mesh: 'SubResource("Quad")', texture: CANVAS_TEXTURE_REF }
    );
    await renderOnLitCanvas(
      <ViewStatusProvider>
        <NodePathProvider path="Root/M">
          <MeshInstance2D node={mesh} />
        </NodePathProvider>
      </ViewStatusProvider>,
      [QUAD, canvasTexture({ normal_texture: FLAT_GREY_REF })]
    );
    await settleSlots();
    expect(onlySlot().canvasTexture?.slot.normalTexture).toBeDefined();
  });
});
